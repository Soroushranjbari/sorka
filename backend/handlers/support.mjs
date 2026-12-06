// FormaDock — Unified Support & Multi-Agent Helpdesk API.
// Combines grounded AI general-support (OpenRouter free chain + deterministic KB fallback),
// public/authenticated ticketing, guest tracking tokens, and role-isolated Support Desk APIs.
//
// Roles:
//   'coach'   -> end-user access only (ask AI, create ticket, view/reply to own tickets)
//   'support' -> dedicated Support Staff employee role (/api/support/staff/* only; NO /api/admin/*)
//   'admin'   -> full founder/admin access (/api/support/staff/* AND /api/admin/*)
//
// Public / Authenticated Endpoints:
//   POST /api/support/ask          -> { ok, answer, category, escalateRecommended, source, kbMatches }
//   POST /api/support/ticket       -> create ticket (guest w/ trackingToken OR Bearer coach)
//   GET  /api/support/my-tickets   -> Bearer: user's tickets | Guest (?code=SUP-...&token=...): 1 ticket
//   POST /api/support/reply        -> user follow-up reply (Bearer or guest code+token)
//
// Staff / Admin Endpoints (require role === 'support' || role === 'admin'):
//   GET  /api/support/staff/tickets -> all tickets, SLA queue stats, list of support staff agents
//   GET  /api/support/staff/ticket  -> full single ticket w/ internal notes + customer snapshot (?id=)
//   POST /api/support/staff/reply   -> public reply or private internal note ({ id, message, internal?, nextStatus? })
//   POST /api/support/staff/assign  -> assign/claim ticket ({ id, assignedTo })
//   POST /api/support/staff/update  -> update status, priority, category ({ id, status?, priority?, category? })
//   POST /api/support/staff/ai-draft-> AI drafts a suggested staff response for human review

import { randomBytes } from 'node:crypto';
import {
  store, j, bearerOf, sessionOf, accountById, accessOf, newId, normEmail, EMAIL_RE
} from '../lib/saas.mjs';
import { planOf, countSeats, adminEmails } from '../lib/billing.mjs';
import { sendMail } from '../lib/mail.mjs';
import { readJsonCapped, tooLarge, badJson, rateLimit, ipOf, tooMany, secure, withLock } from '../lib/guard.mjs';

const SUP_MAX_BYTES = 650_000;
const IMG_DATA_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
function sanitizeAttachment(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const dataUrl = String(raw.dataUrl || '').trim();
  if (!IMG_DATA_RE.test(dataUrl) || dataUrl.length > 480_000) return null;
  return {
    name: String(raw.name || 'screenshot.jpg').replace(/[^\w.\- ]+/g, '').slice(0, 64) || 'screenshot.jpg',
    dataUrl
  };
}
const AI_KEY = (process.env.AI_API_KEY || process.env.OPENROUTER_API_KEY || '').trim();
const AI_BASE = (process.env.AI_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const AI_MODELS = (process.env.AI_MODELS || 'openrouter/free,qwen/qwen3.8-27b:free,google/gemma-4-31b-it:free')
  .split(',').map((s) => s.trim()).filter(Boolean);

const VALID_STATUS = new Set(['open', 'in_progress', 'waiting_user', 'resolved', 'closed']);
const VALID_PRIORITY = new Set(['low', 'normal', 'high', 'urgent']);
const VALID_CATEGORY = new Set(['general', 'billing', 'technical', 'account', 'sales']);

const isSupportStaff = (acct, email) => {
  if (acct?.role === 'admin' || acct?.role === 'support') return true;
  const admins = adminEmails();
  return admins.length > 0 && admins.includes(String(email || '').toLowerCase());
};

/** Grounded Knowledge Base synced with FormaDock plans, pricing & workflows. */
const KB = [
  {
    id: 'free_trial',
    category: 'billing',
    tags: ['free', 'trial', '14', 'card', 'credit', 'prueba', 'gratis', 'tarjeta', 'kostenlos', 'testphase', 'kreditkarte', 'essai', 'gratuit', 'carte', 'رایگان', 'آزمایشی', 'کارت'],
    en: 'Yes — both 14-day Free Trials require NO credit card and activate immediately upon signup. Solo Free Trial unlocks all coaching features for up to 5 clients. Club Free Trial unlocks the Executive Console, 1 HQ branch, up to 3 coaches, and 25 athletes. Your data stays safe if you upgrade later.',
    es: 'Sí — ambas pruebas gratuitas de 14 días NO requieren tarjeta de crédito y se activan al instante. La prueba Solo incluye hasta 5 atletas y la prueba Club desbloquea la Consola Ejecutiva con 1 sede, 3 entrenadores y 25 atletas.',
    de: 'Ja — beide 14-tägigen Testphasen erfordern KEINE Kreditkarte und werden sofort aktiviert. Die Solo-Testphase schaltet alle Coaching-Funktionen für bis zu 5 Athleten frei. Die Club-Testphase bietet die Executive Console mit 1 Standort, bis zu 3 Trainern und 25 Athleten.',
    fr: 'Oui — les deux essais gratuits de 14 jours ne nécessitent AUCUNE carte bancaire et s’activent immédiatement. L’essai Solo débloque toutes les fonctionnalités jusqu’à 5 athlètes. L’essai Club donne accès à la Console Exécutive avec 1 site, jusqu’à 3 coachs et 25 athlètes.',
    fa: 'بله — هر دو دوره آزمایشی ۱۴ روزه کاملاً رایگان و بدون نیاز به کارت بانکی هستند. Trial مربی تکی تا ۵ شاگرد و Trial باشگاهی کنسول مدیریت با ۱ شعبه، ۳ مربی و ۲۵ ورزشکار را فعال می‌کند.'
  },
  {
    id: 'solo_vs_gym',
    category: 'sales',
    tags: ['fit', 'fits', 'difference', 'compare', 'vs', 'solo', 'gym', 'club', 'which', 'choose', 'conviene', 'diferencia', 'unterschied', 'passt', 'studio', 'verein', 'différence', 'choisir', 'salle', 'تفاوت', 'کدام', 'مناسب'],
    en: 'Choose Solo Coach if you train clients independently (1 coach: Basic up to 5 clients €/$5 mo, Professional up to 30 clients €/$14 mo, Elite 50+ up to 500 clients + 250 AI drafts €/$24 mo). Choose Gyms & Organizations if you manage multiple trainers, reception staff, or branches (Gym Studio 100 athletes €/$35 mo, Gym Chain 5 branches / 600 athletes €/$85 mo, Enterprise 25 branches / 3,000 athletes €/$170 mo) with Anti-Poaching client protection.',
    es: 'Elige Solo Coach si entrenas de forma independiente (Básico 5 atletas €/$5, Profesional 30 atletas €/$14, Élite 50+ hasta 500 atletas €/$24). Elige Gimnasios si gestionas varios entrenadores o sedes (Studio 100 atletas €/$35, Chain 5 sedes / 600 atletas €/$85, Enterprise 25 sedes / 3.000 atletas €/$170) con protección Anti-Poaching.',
    de: 'Wähle Solo Coach, wenn du unabhängig trainierst (Basic bis 5 Athleten 5 €/$, Professional bis 30 Athleten 14 €/$, Elite 50+ bis 500 Athleten + 250 KI-Entwürfe 24 €/$ mtl.). Wähle Studios & Organisationen für mehrere Trainer oder Standorte (Gym Studio 100 Athleten 35 €/$, Gym Chain 5 Standorte / 600 Athleten 85 €/$, Enterprise 25 Standorte / 3.000 Athleten 170 €/$) inkl. Abwerbeschutz.',
    fr: 'Choisissez Solo Coach si vous entraînez en indépendant (Basic jusqu’à 5 athlètes 5 €/$ mois, Professional jusqu’à 30 athlètes 14 €/$, Elite 50+ jusqu’à 500 athlètes + 250 brouillons IA 24 €/$). Choisissez Salles & Organisations pour gérer plusieurs coachs ou sites (Studio 100 athlètes 35 €/$, Chain 5 sites / 600 athlètes 85 €/$, Enterprise 25 sites / 3 000 athlètes 170 €/$) avec protection anti-débauchage.',
    fa: 'اگر مربی مستقل هستید بخش Solo Coach (از ۵ شاگرد تا بالای ۵۰ شاگرد در پلن Elite با ۲۵۰ پیش‌نویس AI) مناسب شماست. اگر چند مربی، پذیرش یا چند شعبه دارید پلن‌های Gyms & Organizations (از ۱۰۰ تا ۳۰۰۰ ورزشکار همراه با حفاظت Anti-Poaching) را انتخاب کنید.'
  },
  {
    id: 'billing_cycles',
    category: 'billing',
    tags: ['discount', 'save', 'cycle', 'month', 'months', '3', '6', '12', 'year', 'yearly', 'eur', 'usd', 'currency', 'ahorro', 'descuento', 'rabatt', 'sparen', 'monat', 'jahr', 'währung', 'remise', 'économiser', 'mois', 'annuel', 'devise', 'تخفیف', 'ماهه', 'سالانه', 'یورو', 'دلار'],
    en: 'You can pay in EUR € or USD $ and switch between 4 billing cycles: Monthly, 3 Months (save up to 10% — e.g. Basic €/$14, Pro €/$38, Elite €/$65, Studio €/$95), 6 Months (save up to 14% — Basic €/$26, Pro €/$72, Elite €/$125, Studio €/$180), and Yearly (2 months free — Basic €/$50, Pro €/$140, Elite €/$240, Studio €/$350, Chain €/$850, Enterprise €/$1,700).',
    es: 'Puedes pagar en EUR € o USD $ y elegir 4 ciclos: Mensual, 3 Meses (ahorra hasta 10%: Básico 14, Pro 38, Élite 65, Studio 95), 6 Meses (ahorra hasta 14%: Básico 26, Pro 72, Élite 125, Studio 180) y Anual (2 meses gratis: Básico 50, Pro 140, Élite 240, Studio 350, Chain 850, Enterprise 1.700).',
    de: 'Du kannst in EUR € oder USD $ zahlen und aus 4 Abrechnungszyklen wählen: Monatlich, 3 Monate (bis zu 10 % sparen: Basic 14, Pro 38, Elite 65, Studio 95), 6 Monate (bis zu 14 % sparen: Basic 26, Pro 72, Elite 125, Studio 180) und Jährlich (2 Monate gratis: Basic 50, Pro 140, Elite 240, Studio 350, Chain 850, Enterprise 1.700).',
    fr: 'Vous pouvez payer en EUR € ou USD $ et choisir parmi 4 cycles : Mensuel, 3 Mois (jusqu’à 10 % d’économie : Basic 14, Pro 38, Elite 65, Studio 95), 6 Mois (jusqu’à 14 % : Basic 26, Pro 72, Elite 125, Studio 180) et Annuel (2 mois offerts : Basic 50, Pro 140, Elite 240, Studio 350, Chain 850, Enterprise 1 700).',
    fa: 'امکان پرداخت با یورو (€) و دلار ($) در ۴ دوره وجود دارد: ماهانه، ۳ ماهه (تا ۱۰٪ تخفیف)، ۶ ماهه (تا ۱۴٪ تخفیف) و سالانه (معادل ۲ ماه رایگان برای همه پلن‌های تکی و باشگاهی).'
  },
  {
    id: 'plans_solo',
    category: 'billing',
    tags: ['plan', 'price', 'pricing', 'cost', 'solo', 'basic', 'pro', 'professional', 'elite', '50', 'clients', 'trial', 'precio', 'plan', 'costo', 'preis', 'preise', 'tarif', 'kosten', 'prix', 'tarifs', 'forfait', 'قیمت', 'پلن', 'مربی'],
    en: 'Solo Coach plans include: Free Trial (14 days, up to 5 clients), Basic (€5/$5 mo · €14/3mo · €26/6mo · €50/yr, up to 5 clients), Professional (€14/$14 mo · €38/3mo · €72/6mo · €140/yr, up to 30 clients + payment tracking), and Elite (€24/$24 mo · €65/3mo · €125/6mo · €240/yr, 50+ clients up to 500 + AI Copilot & 250 AI drafts/mo). Both EUR € and USD $ are supported.',
    es: 'Los planes para Entrenadores incluyen: Prueba gratuita (14 días, hasta 5 clientes), Básico (€5/$5 mes · €14/3m · €26/6m · €50/año, hasta 5 clientes), Profesional (€14/$14 mes · €38/3m · €72/6m · €140/año, hasta 30 clientes), y Élite (€24/$24 mes · €65/3m · €125/6m · €240/año, 50+ clientes hasta 500 + Copiloto IA). Se aceptan EUR € y USD $.',
    de: 'Die Solo-Coach-Tarife umfassen: Kostenlose Testphase (14 Tage, bis 5 Athleten), Basic (5 €/$ mtl. · 14 €/3 Mon. · 26 €/6 Mon. · 50 €/Jahr, bis 5 Athleten), Professional (14 €/$ mtl. · 38 €/3 Mon. · 72 €/6 Mon. · 140 €/Jahr, bis 30 Athleten) und Elite (24 €/$ mtl. · 65 €/3 Mon. · 125 €/6 Mon. · 240 €/Jahr, 50+ bis 500 Athleten + KI-Copilot & 250 KI-Entwürfe/Monat).',
    fr: 'Les forfaits Solo Coach incluent : Essai gratuit (14 jours, jusqu’à 5 athlètes), Basic (5 €/$ mois · 14 €/3m · 26 €/6m · 50 €/an, 5 athlètes), Professional (14 €/$ mois · 38 €/3m · 72 €/6m · 140 €/an, 30 athlètes + suivi des paiements) et Elite (24 €/$ mois · 65 €/3m · 125 €/6m · 240 €/an, 50+ jusqu’à 500 athlètes + Copilote IA & 250 brouillons/mois).',
    fa: 'پلن‌های مربی تکی شامل: Trial رایگان (۱۴ روز، تا ۵ شاگرد)، Basic (ماهانه ۵ / ۳ماهه ۱۴ / ۶ماهه ۲۶ / سالانه ۵۰ یورو یا دلار، تا ۵ شاگرد)، Professional (۱۴ ماهانه / ۳۸ / ۷۲ / ۱۴۰، تا ۳۰ شاگرد) و Elite (۲۴ ماهانه / ۶۵ / ۱۲۵ / ۲۴۰، برای ۵۰ شاگرد به بالا تا ۵۰۰ نفر + ۲۵۰ پیش‌نویس AI ماهانه) هستند.'
  },
  {
    id: 'plans_gym',
    category: 'sales',
    tags: ['gym', 'club', 'studio', 'chain', 'enterprise', 'branch', 'branches', 'staff', 'poaching', 'nfc', 'gimnasio', 'club', 'standort', 'kette', 'team', 'succursale', 'équipe', 'entreprise', 'باشگاه', 'سازمانی', 'شعبه'],
    en: 'Gyms & Organizations plans include: Club Free Trial (14 days, 1 HQ, 3 coaches, 25 athletes), Gym Studio (€35/$35 mo · €95/3mo · €180/6mo · €350/yr · 1 branch, 5 coaches, 100 athletes), Gym Chain (€85/$85 mo · €230/3mo · €440/6mo · €850/yr · 5 branches, 20 trainers, 600 athletes), and Enterprise (€170/$170 mo · €460/3mo · €880/6mo · €1,700/yr · 25 branches, 100 coaches, 3,000 athletes). All club plans include Anti-Poaching client transfer and Executive Console governance.',
    es: 'Los planes de Gimnasios y Clubes incluyen: Club Trial (14 días, 1 sede, 3 coaches, 25 atletas), Gym Studio (€35/$35 mes, 1 sede, 5 coaches, 100 atletas), Gym Chain (€85/$85 mes, 5 sedes, 20 entrenadores, 600 atletas) y Enterprise (€170/$170 mes, 25 sedes, 100 coaches, 3.000 atletas) con protección Anti-Poaching.',
    de: 'Die Studio- & Organisationstarife umfassen: Club-Testphase (14 Tage, 1 Standort, 3 Trainer, 25 Athleten), Gym Studio (35 €/$ mtl., 1 Standort, 5 Trainer, 100 Athleten), Gym Chain (85 €/$ mtl., 5 Standorte, 20 Trainer, 600 Athleten) und Enterprise (170 €/$ mtl., 25 Standorte, 100 Trainer, 3.000 Athleten) mit Abwerbeschutz und Executive Console.',
    fr: 'Les forfaits Salles & Organisations incluent : Essai Club (14 jours, 1 site, 3 coachs, 25 athlètes), Gym Studio (35 €/$ mois, 1 site, 5 coachs, 100 athlètes), Gym Chain (85 €/$ mois, 5 sites, 20 coachs, 600 athlètes) et Enterprise (170 €/$ mois, 25 sites, 100 coachs, 3 000 athlètes) avec protection anti-débauchage et Console Exécutive.',
    fa: 'پلن‌های باشگاه و سازمان‌ها شامل Club Trial رایگان، Gym Studio (ماهانه ۳۵ / سالانه ۳۵۰، ۱ شعبه و ۱۰۰ ورزشکار)، Gym Chain (ماهانه ۸۵ / سالانه ۸۵۰، ۵ شعبه و ۶۰۰ ورزشکار) و Enterprise (ماهانه ۱۷۰ / سالانه ۱۷۰۰، تا ۲۵ شعبه و ۳۰۰۰ ورزشکار) همراه با پنل Executive و انتقال ضدجذب شاگرد هستند.'
  },
  {
    id: 'activate_code',
    category: 'billing',
    tags: ['code', 'coupon', 'activate', 'redeem', 'checkout', 'payment', 'buy', 'código', 'activar', 'compra', 'aktivieren', 'einlösen', 'gutschein', 'kauf', 'activer', 'utiliser', 'paiement', 'achat', 'کد', 'فعال', 'خرید', 'پرداخت'],
    en: 'After completing checkout, you receive an activation code (e.g. PRO-XXXX). If you enter a password during checkout, your account is created and activated automatically. If you already have an account, sign in to the app (/app) → open Settings → Account → enter your code and click Redeem.',
    es: 'Al completar tu compra recibes un código de activación (ej. PRO-XXXX). Si ingresas una contraseña en el pago, tu cuenta se activa automáticamente. Si ya tienes cuenta, entra a la app (/app) → Ajustes → Cuenta → introduce el código y pulsa Canjear.',
    de: 'Nach dem Kauf erhältst du einen Aktivierungscode (z. B. PRO-XXXX). Wenn du beim Checkout ein Passwort eingibst, wird dein Konto automatisch aktiviert. Wenn du bereits ein Konto hast, melde dich in der App (/app) an → Einstellungen → Konto → Code eingeben und Einlösen klicken.',
    fr: 'Après le paiement, vous recevez un code d’activation (ex. PRO-XXXX). Si vous saisissez un mot de passe lors du paiement, votre compte est créé et activé automatiquement. Sinon, connectez-vous à l’app (/app) → Paramètres → Compte → saisissez votre code et cliquez sur Activer.',
    fa: 'پس از خرید، کد فعال‌سازی به شما نمایش داده می‌شود. اگر هنگام خرید رمز عبور وارد کرده باشید حسابتان خودکار فعال می‌شود؛ در غیر این صورت وارد اپلیکیشن (/app) شوید و در بخش Settings → Account کد را وارد کرده و فعال کنید.'
  },
  {
    id: 'connect_client',
    category: 'technical',
    tags: ['client', 'athlete', 'join', 'workspace', 'connect', 'qr', 'link', 'invite', 'atleta', 'conectar', 'athlet', 'verbinden', 'einladen', 'athlète', 'connecter', 'rejoindre', 'inviter', 'شاگرد', 'اتصال', 'ورود'],
    en: 'To connect an athlete: open Clients inside your coach workspace → click the copy/QR icon next to the athlete to copy their personal join code. Your athlete opens FormaDock (/app), picks Athlete / Client login, and enters that code once to sync workouts, meals, measurements, and chat.',
    es: 'Para conectar un atleta: ve a Clientes en tu espacio → pulsa el icono de copiar o QR junto al atleta. El atleta abre FormaDock (/app), selecciona acceso de Atleta e introduce su código para ver sus rutinas, nutrición, progreso y chat.',
    de: 'Um einen Athleten zu verbinden: Öffne Athleten in deinem Arbeitsbereich → klicke auf das Kopier-/QR-Symbol neben dem Athleten. Dein Athlet öffnet FormaDock (/app), wählt Athleten-Login und gibt den Code einmalig ein, um Trainingspläne, Ernährung, Messungen und Chat zu synchronisieren.',
    fr: 'Pour connecter un athlète : ouvrez Athlètes dans votre espace coach → cliquez sur l’icône Copier/QR à côté de l’athlète. Votre athlète ouvre FormaDock (/app), choisit Connexion Athlète et saisit ce code une seule fois pour synchroniser séances, nutrition, mesures et messagerie.',
    fa: 'برای اتصال شاگرد: در لیست Clients روی آیکون کپی یا QR کنار نام شاگرد بزنید تا کد اختصاصی‌اش کپی شود. شاگرد وارد صفحه ورود (/app) شده و با انتخاب بخش شاگرد این کد را وارد می‌کند.'
  },
  {
    id: 'form_check_ai',
    category: 'technical',
    tags: ['camera', 'pose', 'form', 'check', 'squat', 'vbt', 'ai', 'workout', 'nutrition', 'cámara', 'ia', 'kamera', 'ki', 'technik', 'ernährung', 'caméra', 'ia', 'technique', 'entraînement', 'دوربین', 'هوش مصنوعی', 'تمرین'],
    en: 'FormaDock includes on-device 33-point Live Camera Form Check (tracks depth, tempo, reps, and knee valgus privately inside your browser without uploading video) plus an AI Assistant for workout drafts, nutrition insights, and progress analysis ("the coach always reviews and decides").',
    es: 'FormaDock incluye análisis técnico en vivo por cámara de 33 puntos en el dispositivo (profundidad, tempo, repeticiones sin subir vídeos) y un Asistente IA para borradores de rutinas y nutrición ("tú siempre revisas y decides").',
    de: 'FormaDock bietet eine lokale 33-Punkt-Live-Kamera-Technikanalyse direkt im Browser (ohne Video-Upload) sowie einen KI-Assistenten für Trainingsentwürfe, Ernährungs-Insights und Fortschrittsanalysen („Der Trainer prüft und entscheidet immer“).',
    fr: 'FormaDock inclut une analyse technique en direct par caméra à 33 points sur l’appareil (profondeur, tempo, répétitions sans envoi vidéo) ainsi qu’un Assistant IA pour les brouillons de séances et la nutrition (« le coach valide toujours »).',
    fa: 'سیستم آنالیز دوربین ۳۳ نقطه‌ای به صورت محلی روی مرورگر کار می‌کند (بدون آپلود ویدیو) و دستیار AI برای پیش‌نویس برنامه تمرینی و تغذیه زیر نظر مستقیم مربی در دسترس است.'
  },
  {
    id: 'account_security',
    category: 'account',
    tags: ['password', 'forgot', 'reset', 'login', 'sign', 'locked', 'suspended', 'contraseña', 'cuenta', 'passwort', 'zurücksetzen', 'gesperrt', 'konto', 'mot de passe', 'oublié', 'compte', 'bloqué', 'رمز', 'فراموشی', 'مسدود'],
    en: 'You can reset your password on the login screen via Forgot Password, or update it anytime under Settings → Security (updating password automatically logs out other devices). If your account shows suspended or you cannot access a paid order, submit a Human Support ticket here so our team resolves it.',
    es: 'Puedes restablecer tu contraseña desde "¿Olvidaste tu contraseña?" o en Ajustes → Seguridad. Si tu cuenta aparece suspendida o tienes problemas con un pago, envía un ticket a nuestro equipo humano aquí mismo.',
    de: 'Du kannst dein Passwort auf dem Login-Bildschirm über „Passwort vergessen“ zurücksetzen oder jederzeit unter Einstellungen → Sicherheit ändern. Bei gesperrtem Konto oder Zahlungsproblemen sende hier ein Ticket an unseren menschlichen Support.',
    fr: 'Vous pouvez réinitialiser votre mot de passe via « Mot de passe oublié » ou sous Paramètres → Sécurité. Si votre compte est suspendu ou si vous avez un souci de paiement, envoyez un ticket à notre équipe humaine ici même.',
    fa: 'برای بازیابی رمز از گزینه Forgot Password در صفحه ورود استفاده کنید یا در بخش Settings → Security رمز را تغییر دهید. در صورت مسدودی یا مشکل دسترسی، تیکت پشتیبانی ثبت کنید تا تیم انسانی بررسی کند.'
  }
];

const ESCALATE_RE = /\b(refund|charge|charged|billing issue|payment failed|didn'?t receive|did not receive|missing code|bug|crash|error|broken|suspended|locked|hacked|delete account|gdpr|invoice|enterprise custom|human|agent|representative|person|talk to someone|rückerstattung|zahlung|rechnung|fehler|gesperrt|mitarbeiter|mensch|dsgvo|remboursement|facture|erreur|suspendu|agent|humain|rgpd)\b|پرداخت|کسر|برگشت|باگ|خطا|مسدود|پشتیبان|اپراتور|انسان|فاکتور/i;

async function readSmall(req) {
  const { data, tooLarge: big, bad } = await readJsonCapped(req, SUP_MAX_BYTES);
  if (big) return { err: tooLarge(SUP_MAX_BYTES) };
  if (bad) return { err: badJson() };
  return { data: data || {} };
}

function normLang(v, text = '') {
  if (v === 'es' || v === 'de' || v === 'fr' || v === 'fa' || v === 'en') return v;
  if (/[\u0600-\u06FF]/.test(text)) return 'fa';
  return 'en';
}

function kbMatch(question, lang) {
  const q = String(question || '').toLowerCase();
  const scored = KB.map((item) => {
    let score = 0;
    for (const tag of item.tags) {
      if (q.includes(tag)) score += tag.length >= 5 ? 3 : 2;
    }
    return { item, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);

  const escalateRecommended = ESCALATE_RE.test(question);
  if (!scored.length) {
    const category = escalateRecommended ? 'billing' : 'general';
    const fallback = lang === 'es'
      ? 'Puedo ayudarte con planes, precios (mensual, 3/6 meses y anual en EUR o USD), códigos de activación, conexión de atletas o uso de la app. Si necesitas revisar un pago, cuenta específica o soporte técnico, abre un ticket con nuestro equipo humano abajo.'
      : lang === 'de'
      ? 'Ich helfe dir gerne bei Tarifen & Preisen (Monatlich, 3/6 Monate, Jährlich in EUR oder USD), Aktivierungscodes, Athleten-Verbindung, Studio-Standorten und KI-Tools. Bei Zahlungsproblemen, Fehlern oder Kontowünschen erstelle bitte ein Ticket für unser Support-Team.'
      : lang === 'fr'
      ? 'Je peux vous aider sur les forfaits et tarifs (Mensuel, 3/6 mois, Annuel en EUR ou USD), les codes d’activation, la connexion des athlètes, les sites multi-salles et les outils IA. Pour un souci de facturation, un bug ou votre compte, ouvrez un ticket avec notre équipe humaine.'
      : lang === 'fa'
      ? 'من می‌توانم درباره پلن‌ها، قیمت‌های ماهانه/۳/۶/۱۲ ماهه (یورو و دلار)، نحوه فعال‌سازی کد، اتصال شاگردان و امکانات سیستم راهنماییتان کنم. اگر مشکل پرداخت، اکانت یا موضوع اختصاصی دارید، روی دکمه «ثبت تیکت پشتیبانی انسانی» بزنید.'
      : 'I can help with FormaDock plans & pricing (Monthly, 3/6 Months, Yearly in EUR or USD), activation codes, connecting athletes, gym multi-branch setup, and AI tools. If you have a billing issue, bug, or account-specific request, click "Talk to Human Support" to submit a ticket.';
    return { answer: fallback, category, escalateRecommended: true, matches: [] };
  }

  const top = scored[0].item;
  const second = scored[1]?.item;
  let answer = top[lang] || top.en;
  if (second && scored[1].score >= 4) {
    answer += '\n\n' + (second[lang] || second.en);
  }
  return {
    answer,
    category: top.category,
    escalateRecommended,
    matches: scored.slice(0, 2).map((s) => s.item.id)
  };
}

async function callSupportAI({ question, history = [], lang = 'en', userCtx = '' }) {
  if (!AI_KEY) return null;
  const kbDigest = KB.map((k) => `[${k.id}] ${k.en}`).join('\n');
  const langName = lang === 'es' ? 'Spanish' : (lang === 'de' ? 'German' : (lang === 'fr' ? 'French' : (lang === 'fa' ? 'Persian (Farsi)' : 'English')));
  const sys = [
    `You are FormaDock's official Customer Support AI Assistant. Reply concisely, warmly, and accurately in ${langName}.`,
    'RULES:',
    '1. Answer ONLY using verified facts from the FormaDock Knowledge Base below. NEVER invent features, discounts, or prices not stated.',
    '2. Keep replies short (2-5 sentences) and actionable with exact menu paths.',
    '3. If the user asks about a failed/missing payment, refund, suspended account, bug, login lockout, or custom Enterprise deal, briefly acknowledge and clearly tell them to submit a Human Support ticket right in this widget so an agent handles their account safely.',
    userCtx ? `CURRENT USER CONTEXT: ${userCtx}` : '',
    '',
    'VERIFIED KNOWLEDGE BASE:',
    kbDigest
  ].filter(Boolean).join('\n');

  const msgs = [{ role: 'system', content: sys }];
  for (const h of (Array.isArray(history) ? history.slice(-6) : [])) {
    if (!h || !h.content) continue;
    msgs.push({ role: h.role === 'user' ? 'user' : 'assistant', content: String(h.content).slice(0, 600) });
  }
  msgs.push({ role: 'user', content: String(question).slice(0, 800) });

  for (const model of AI_MODELS.slice(0, 2)) {
    try {
      const r = await fetch(`${AI_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${AI_KEY}`,
          'content-type': 'application/json',
          'http-referer': process.env.COACH_OS_URL || 'https://formadock.app',
          'x-title': 'FormaDock Support'
        },
        body: JSON.stringify({ model, messages: msgs, max_tokens: 900, temperature: 0.25 }),
        signal: AbortSignal.timeout(12_000)
      });
      if (!r.ok) continue;
      const d = await r.json().catch(() => null);
      const txt = d?.choices?.[0]?.message?.content?.trim();
      if (txt) return { answer: txt, model };
    } catch {}
  }
  return null;
}

function sanitizeTicketForUser(tk) {
  if (!tk) return null;
  return {
    id: tk.id,
    code: tk.code,
    subject: tk.subject,
    category: tk.category,
    priority: tk.priority,
    status: tk.status,
    lang: tk.lang || 'en',
    origin: tk.origin || 'web',
    assignedToName: tk.assignedToName || '',
    csat: tk.csat || null,
    messages: (tk.messages || []).filter((m) => !m.internal).map((m) => ({
      id: m.id,
      at: m.at,
      authorType: m.authorType,
      authorName: m.authorName,
      body: m.body,
      attachment: m.attachment || null
    })),
    createdAt: tk.createdAt,
    updatedAt: tk.updatedAt
  };
}

async function loadTickets(st) {
  const idx = (await st.get('index:support', { type: 'json' })) || [];
  const seen = new Set();
  const list = [];
  for (const id of idx.slice(0, 2000)) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    try {
      const tk = await st.get(`ticket:${id}`, { type: 'json' });
      if (tk) list.push(tk);
    } catch {}
  }
  list.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  return list;
}

async function listSupportAgents(st) {
  const idx = (await st.get('index:coaches', { type: 'json' })) || [];
  const adminsEnv = new Set(adminEmails());
  const agents = [];
  for (const id of idx.slice(0, 5000)) {
    try {
      const ptr = await st.get(`acct-by-id:${id}`, { type: 'json' });
      if (!ptr?.email) continue;
      const a = await st.get(`acct:${String(ptr.email).toLowerCase()}`, { type: 'json' });
      if (!a) continue;
      if (a.role === 'admin' || a.role === 'support' || adminsEnv.has(String(a.email).toLowerCase())) {
        agents.push({
          id: a.id,
          email: a.email,
          name: a.name || a.email,
          role: a.role === 'support' ? 'support' : 'admin'
        });
      }
    } catch {}
  }
  return agents;
}

async function postAsk(req, st) {
  const ip = ipOf(req);
  const lim = rateLimit(`supask:${ip}`, 30, 60_000);
  if (!lim.ok) return tooMany(lim.retryAfter);

  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const question = String(body.question || '').trim();
  if (question.length < 2) return j(400, { ok: false, error: 'bad-question' });
  const lang = normLang(body.lang, question);

  let userCtx = '';
  const tok = bearerOf(req);
  if (tok) {
    const s = await sessionOf(st, tok);
    if (s) {
      const acct = await accountById(st, s.coachId);
      if (acct) userCtx = `Signed in as ${acct.name || acct.email}, plan=${acct.plan || 'trial'}, access=${accessOf(acct).status}`;
    }
  }

  const kb = kbMatch(question, lang);
  const aiRes = await callSupportAI({ question, history: body.history, lang, userCtx });
  if (aiRes) {
    return j(200, {
      ok: true,
      answer: aiRes.answer,
      model: aiRes.model,
      source: 'ai',
      category: kb.category,
      escalateRecommended: kb.escalateRecommended
    });
  }
  return j(200, {
    ok: true,
    answer: kb.answer,
    source: 'kb',
    category: kb.category,
    escalateRecommended: kb.escalateRecommended,
    kbMatches: kb.matches
  });
}

async function postTicket(req, st) {
  const ip = ipOf(req);
  const lim = rateLimit(`suptk:${ip}`, 15, 60_000);
  if (!lim.ok) return tooMany(lim.retryAfter);

  const { data: body, err } = await readSmall(req);
  if (err) return err;

  let acct = null;
  const tok = bearerOf(req);
  if (tok) {
    const s = await sessionOf(st, tok);
    if (s) acct = await accountById(st, s.coachId);
  }

  const email = normEmail(acct?.email || body.email);
  const name = String(acct?.name || body.name || '').trim().slice(0, 80);
  const subject = String(body.subject || '').trim().slice(0, 140);
  const attachment = sanitizeAttachment(body.attachment);
  const message = String(body.message || '').trim().slice(0, 4000) || (attachment ? `[Screenshot: ${attachment.name}]` : '');
  const category = VALID_CATEGORY.has(body.category) ? body.category : 'general';
  const priority = VALID_PRIORITY.has(body.priority) ? body.priority : (ESCALATE_RE.test(`${subject} ${message}`) ? 'high' : 'normal');
  const lang = normLang(body.lang, `${subject} ${message}`);

  if (!EMAIL_RE.test(email)) return j(400, { ok: false, error: 'bad-email' });
  if (subject.length < 3) return j(400, { ok: false, error: 'bad-subject' });
  if (message.length < 5 && !attachment) return j(400, { ok: false, error: 'bad-message' });

  let workspaceCode = null;
  if (acct?.workspaceId) {
    try {
      const m = await st.get(`ws-meta:${acct.workspaceId}`, { type: 'json' });
      workspaceCode = m?.code || null;
    } catch {}
  }

  const aiHistory = Array.isArray(body.aiHistory)
    ? body.aiHistory.slice(-20).map((h) => ({
        role: h?.role === 'user' ? 'user' : 'assistant',
        content: String(h?.content || '').slice(0, 800)
      })).filter((h) => h.content)
    : [];

  return withLock('support-tickets', async () => {
    const seq = ((await st.get('support:seq', { type: 'json' })) || 1000) + 1;
    await st.setJSON('support:seq', seq);
    const id = newId('sup');
    const code = `SUP-${seq}`;
    const trackingToken = randomBytes(12).toString('hex');
    const now = Date.now();
    const ticket = {
      id,
      code,
      trackingToken,
      coachId: acct?.id || null,
      email,
      name: name || email.split('@')[0],
      plan: acct?.plan || 'visitor',
      workspaceCode,
      subject,
      category,
      priority,
      status: 'open',
      lang,
      origin: String(body.origin || (acct ? 'app' : 'shop')).slice(0, 32),
      pageUrl: String(body.pageUrl || '').slice(0, 200),
      assignedTo: '',
      assignedToName: '',
      aiHistory,
      messages: [
        {
          id: newId('msg'),
          at: now,
          authorType: 'customer',
          authorName: name || email,
          authorEmail: email,
          internal: false,
          body: message,
          ...(attachment ? { attachment } : {})
        }
      ],
      createdAt: now,
      updatedAt: now
    };
    await st.setJSON(`ticket:${id}`, ticket);
    await st.setJSON(`ticket-code:${code}`, { id });

    const idx = (await st.get('index:support', { type: 'json' })) || [];
    idx.unshift(id);
    await st.setJSON('index:support', idx.slice(0, 2000));

    const uidx = (await st.get(`support-by-email:${email}`, { type: 'json' })) || [];
    uidx.unshift(id);
    await st.setJSON(`support-by-email:${email}`, uidx.slice(0, 200));

    sendMail({
      to: email,
      subject: `[${code}] FormaDock Support Ticket Received — ${subject}`,
      html: `<p>Hi ${ticket.name},</p><p>We received your request <b>${code}</b> (${subject}). Our support team will reply soon. You can track or reply using code <b>${code}</b>.</p>`
    }).catch(() => {});

    return j(200, { ok: true, ticket: sanitizeTicketForUser(ticket), trackingToken });
  });
}

async function getMyTickets(req, st) {
  const url = new URL(req.url);
  const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
  const gTok = String(url.searchParams.get('token') || '').trim();
  const tok = bearerOf(req);

  if (tok) {
    const s = await sessionOf(st, tok);
    if (!s) return j(401, { ok: false, error: 'unauthorized' });
    const acct = await accountById(st, s.coachId);
    if (!acct) return j(401, { ok: false, error: 'unauthorized' });
    const uidx = (await st.get(`support-by-email:${acct.email}`, { type: 'json' })) || [];
    const list = [];
    for (const id of uidx.slice(0, 100)) {
      const tk = await st.get(`ticket:${id}`, { type: 'json' });
      if (tk) list.push(sanitizeTicketForUser(tk));
    }
    list.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
    return j(200, { ok: true, tickets: list });
  }

  if (code && gTok) {
    const ptr = await st.get(`ticket-code:${code}`, { type: 'json' });
    if (!ptr?.id) return j(404, { ok: false, error: 'ticket-not-found' });
    const tk = await st.get(`ticket:${ptr.id}`, { type: 'json' });
    if (!tk || tk.trackingToken !== gTok) return j(403, { ok: false, error: 'invalid-tracking-token' });
    return j(200, { ok: true, tickets: [sanitizeTicketForUser(tk)] });
  }

  return j(401, { ok: false, error: 'unauthorized' });
}

async function postUserReply(req, st) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const attachment = sanitizeAttachment(body.attachment);
  const msg = String(body.message || '').trim().slice(0, 4000) || (attachment ? `[Screenshot: ${attachment.name}]` : '');
  if (msg.length < 2 && !attachment) return j(400, { ok: false, error: 'bad-message' });

  let acct = null;
  const tok = bearerOf(req);
  if (tok) {
    const s = await sessionOf(st, tok);
    if (s) acct = await accountById(st, s.coachId);
  }
  const code = String(body.code || '').trim().toUpperCase();
  const idParam = String(body.id || '').trim();
  const gTok = String(body.token || '').trim();

  let ticketId = idParam;
  if (!ticketId && code) {
    const ptr = await st.get(`ticket-code:${code}`, { type: 'json' });
    ticketId = ptr?.id || '';
  }
  if (!ticketId) return j(404, { ok: false, error: 'ticket-not-found' });

  return withLock(`ticket:${ticketId}`, async () => {
    const tk = await st.get(`ticket:${ticketId}`, { type: 'json' });
    if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });

    const ownerMatch = acct && (tk.coachId === acct.id || tk.email === acct.email);
    const guestMatch = gTok && tk.trackingToken === gTok;
    if (!ownerMatch && !guestMatch) return j(403, { ok: false, error: 'forbidden' });

    const now = Date.now();
    tk.messages = tk.messages || [];
    tk.messages.push({
      id: newId('msg'),
      at: now,
      authorType: 'customer',
      authorName: acct?.name || tk.name || tk.email,
      authorEmail: acct?.email || tk.email,
      internal: false,
      body: msg,
      ...(attachment ? { attachment } : {})
    });
    if (tk.status === 'waiting_user' || tk.status === 'resolved' || tk.status === 'closed') {
      tk.status = 'open';
    }
    tk.updatedAt = now;
    await st.setJSON(`ticket:${ticketId}`, tk);
    return j(200, { ok: true, ticket: sanitizeTicketForUser(tk) });
  });
}

async function postRate(req, st) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const rating = Math.round(Number(body.rating));
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return j(400, { ok: false, error: 'bad-rating' });

  let acct = null;
  const tok = bearerOf(req);
  if (tok) {
    const s = await sessionOf(st, tok);
    if (s) acct = await accountById(st, s.coachId);
  }
  const code = String(body.code || '').trim().toUpperCase();
  const idParam = String(body.id || '').trim();
  const gTok = String(body.token || '').trim();
  let ticketId = idParam;
  if (!ticketId && code) {
    const ptr = await st.get(`ticket-code:${code}`, { type: 'json' });
    ticketId = ptr?.id || '';
  }
  if (!ticketId) return j(404, { ok: false, error: 'ticket-not-found' });

  return withLock(`ticket:${ticketId}`, async () => {
    const tk = await st.get(`ticket:${ticketId}`, { type: 'json' });
    if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });
    const ownerMatch = acct && (tk.coachId === acct.id || tk.email === acct.email);
    const guestMatch = gTok && tk.trackingToken === gTok;
    if (!ownerMatch && !guestMatch) return j(403, { ok: false, error: 'forbidden' });

    tk.csat = {
      rating,
      comment: String(body.comment || '').trim().slice(0, 500),
      at: Date.now()
    };
    tk.updatedAt = Date.now();
    await st.setJSON(`ticket:${ticketId}`, tk);
    return j(200, { ok: true, ticket: sanitizeTicketForUser(tk) });
  });
}

async function requireStaff(req, st) {
  const s = await sessionOf(st, bearerOf(req));
  if (!s) return { err: j(401, { ok: false, error: 'unauthorized' }) };
  const acct = await accountById(st, s.coachId);
  if (!acct) return { err: j(401, { ok: false, error: 'unauthorized' }) };
  if (!isSupportStaff(acct, s.email)) return { err: j(403, { ok: false, error: 'forbidden' }) };
  return { acct, session: s };
}

async function staffListTickets(st) {
  const [tickets, agents] = await Promise.all([loadTickets(st), listSupportAgents(st)]);
  const stats = { total: tickets.length, open: 0, in_progress: 0, waiting_user: 0, resolved: 0, unassigned: 0, urgent: 0, ratedCount: 0, avgCsat: null };
  let csatSum = 0;
  for (const tk of tickets) {
    if (stats[tk.status] !== undefined) stats[tk.status]++;
    if (!tk.assignedTo && tk.status !== 'resolved' && tk.status !== 'closed') stats.unassigned++;
    if (tk.priority === 'urgent' && tk.status !== 'resolved' && tk.status !== 'closed') stats.urgent++;
    if (tk.csat && tk.csat.rating >= 1 && tk.csat.rating <= 5) {
      stats.ratedCount++;
      csatSum += tk.csat.rating;
    }
  }
  if (stats.ratedCount > 0) stats.avgCsat = Math.round((csatSum / stats.ratedCount) * 10) / 10;
  return j(200, {
    ok: true,
    stats,
    agents,
    tickets: tickets.map((tk) => ({
      id: tk.id,
      code: tk.code,
      email: tk.email,
      name: tk.name,
      plan: tk.plan,
      workspaceCode: tk.workspaceCode,
      subject: tk.subject,
      category: tk.category,
      priority: tk.priority,
      status: tk.status,
      lang: tk.lang,
      origin: tk.origin,
      assignedTo: tk.assignedTo || '',
      assignedToName: tk.assignedToName || '',
      csat: tk.csat || null,
      msgCount: (tk.messages || []).filter((m) => !m.internal).length,
      lastMessagePreview: (tk.messages || []).slice(-1)[0]?.body?.slice(0, 90) || '',
      createdAt: tk.createdAt,
      updatedAt: tk.updatedAt
    }))
  });
}

async function staffGetTicket(req, st) {
  const url = new URL(req.url);
  const id = String(url.searchParams.get('id') || '').trim();
  const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
  let tkId = id;
  if (!tkId && code) {
    const ptr = await st.get(`ticket-code:${code}`, { type: 'json' });
    tkId = ptr?.id || '';
  }
  if (!tkId) return j(400, { ok: false, error: 'bad-id' });
  const tk = await st.get(`ticket:${tkId}`, { type: 'json' });
  if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });

  let customer = null;
  if (tk.email) {
    try {
      const a = await st.get(`acct:${String(tk.email).toLowerCase()}`, { type: 'json' });
      if (a) {
        let seats = null, wsCode = tk.workspaceCode || null;
        if (a.workspaceId) {
          const m = await st.get(`ws-meta:${a.workspaceId}`, { type: 'json' });
          if (m?.data) seats = countSeats(m.data);
          if (m?.code) wsCode = m.code;
        }
        const endsAt = a.sub_ends_at || a.trialEndsAt || null;
        customer = {
          id: a.id,
          name: a.name || '',
          email: a.email,
          plan: a.plan || 'trial',
          access: accessOf(a),
          seats,
          maxSeats: planOf(a).maxClients,
          daysLeft: endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 86400000)) : null,
          workspaceCode: wsCode
        };
      }
    } catch {}
  }
  return j(200, { ok: true, ticket: tk, customer });
}

async function staffReply(req, st, staff) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const id = String(body.id || '').trim();
  const attachment = sanitizeAttachment(body.attachment);
  const message = String(body.message || '').trim().slice(0, 4000) || (attachment ? `[Screenshot: ${attachment.name}]` : '');
  const internal = !!body.internal;
  if (!id || (message.length < 1 && !attachment)) return j(400, { ok: false, error: 'bad-request' });

  return withLock(`ticket:${id}`, async () => {
    const tk = await st.get(`ticket:${id}`, { type: 'json' });
    if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });
    const now = Date.now();
    tk.messages = tk.messages || [];
    tk.messages.push({
      id: newId('msg'),
      at: now,
      authorType: internal ? 'internal_note' : 'staff',
      authorName: staff.name || staff.email,
      authorEmail: staff.email,
      authorRole: staff.role === 'support' ? 'support' : 'admin',
      internal,
      body: message,
      ...(attachment ? { attachment } : {})
    });
    if (!internal) {
      tk.status = VALID_STATUS.has(body.nextStatus) ? body.nextStatus : 'waiting_user';
      if (!tk.assignedTo) {
        tk.assignedTo = staff.email;
        tk.assignedToName = staff.name || staff.email;
      }
      sendMail({
        to: tk.email,
        subject: `Re: [${tk.code}] ${tk.subject}`,
        html: `<p>Hi ${tk.name || ''},</p><p>Our support specialist replied to your ticket <b>${tk.code}</b>:</p><blockquote>${message.replace(/</g, '&lt;')}</blockquote>`
      }).catch(() => {});
    }
    tk.updatedAt = now;
    await st.setJSON(`ticket:${id}`, tk);
    return j(200, { ok: true, ticket: tk });
  });
}

async function staffAssign(req, st, staff) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const id = String(body.id || '').trim();
  const targetEmail = normEmail(body.assignedTo || '');
  if (!id) return j(400, { ok: false, error: 'bad-id' });

  let assignedName = '';
  if (targetEmail) {
    const a = await st.get(`acct:${targetEmail}`, { type: 'json' });
    if (!a || !isSupportStaff(a, a.email)) return j(400, { ok: false, error: 'not-support-staff' });
    assignedName = a.name || a.email;
  }

  return withLock(`ticket:${id}`, async () => {
    const tk = await st.get(`ticket:${id}`, { type: 'json' });
    if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });
    tk.assignedTo = targetEmail;
    tk.assignedToName = assignedName;
    if (targetEmail && tk.status === 'open') tk.status = 'in_progress';
    tk.updatedAt = Date.now();
    tk.messages = tk.messages || [];
    tk.messages.push({
      id: newId('msg'),
      at: tk.updatedAt,
      authorType: 'internal_note',
      authorName: staff.name || staff.email,
      internal: true,
      body: targetEmail ? `Assigned ticket to ${assignedName} (${targetEmail})` : 'Unassigned ticket'
    });
    await st.setJSON(`ticket:${id}`, tk);
    return j(200, { ok: true, ticket: tk });
  });
}

async function staffUpdate(req, st) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const id = String(body.id || '').trim();
  if (!id) return j(400, { ok: false, error: 'bad-id' });

  return withLock(`ticket:${id}`, async () => {
    const tk = await st.get(`ticket:${id}`, { type: 'json' });
    if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });
    if (body.status && VALID_STATUS.has(body.status)) tk.status = body.status;
    if (body.priority && VALID_PRIORITY.has(body.priority)) tk.priority = body.priority;
    if (body.category && VALID_CATEGORY.has(body.category)) tk.category = body.category;
    tk.updatedAt = Date.now();
    await st.setJSON(`ticket:${id}`, tk);
    return j(200, { ok: true, ticket: tk });
  });
}

async function staffAiDraft(req, st) {
  const { data: body, err } = await readSmall(req);
  if (err) return err;
  const id = String(body.id || '').trim();
  const tk = id ? await st.get(`ticket:${id}`, { type: 'json' }) : null;
  if (!tk) return j(404, { ok: false, error: 'ticket-not-found' });

  const lastCustomer = [...(tk.messages || [])].reverse().find((m) => m.authorType === 'customer')?.body || tk.subject;
  const tLang = normLang(tk.lang, `${tk.subject} ${lastCustomer}`);
  const kb = kbMatch(`${tk.subject} ${lastCustomer}`, tLang);
  const aiRes = await callSupportAI({
    question: `Draft a helpful human agent reply for this ticket (${tk.code}, subject: "${tk.subject}"). Customer wrote: "${lastCustomer}"`,
    lang: tLang,
    userCtx: `Customer=${tk.name} (${tk.email}), Plan=${tk.plan}, Category=${tk.category}`
  });
  const genericStaff = tLang === 'es'
    ? `Hola ${tk.name || ''},\n\nGracias por contactarnos sobre "${tk.subject}". Estamos revisando tu caso (${tk.code}) y te responderemos con los detalles a la brevedad.`
    : tLang === 'de'
    ? `Hallo ${tk.name || ''},\n\nvielen Dank für deine Nachricht zu „${tk.subject}“. Wir prüfen dein Anliegen (${tk.code}) und melden uns in Kürze mit einem Update.`
    : tLang === 'fr'
    ? `Bonjour ${tk.name || ''},\n\nMerci pour votre message concernant « ${tk.subject} ». Nous examinons votre demande (${tk.code}) et revenons vers vous très rapidement.`
    : tLang === 'fa'
    ? `سلام ${tk.name || 'دوست عزیز'}،\n\nممنون از پیام شما درباره «${tk.subject}». تیم پشتیبانی تیکت ${tk.code} را بررسی می‌کند و به‌زودی نتیجه را به شما اطلاع می‌دهد.`
    : `Hi ${tk.name || 'there'},\n\nThanks for reaching out about "${tk.subject}". I'm reviewing your ticket (${tk.code}) now and will follow up shortly with the next steps.`;
  const draft = aiRes?.answer || (kb.matches.length ? kb.answer : genericStaff);
  return j(200, { ok: true, draft, source: aiRes ? 'ai' : (kb.matches.length ? 'kb' : 'template') });
}

export default async (req) => {
  const st = store();
  const url = new URL(req.url);
  const segs = url.pathname.split('/').filter(Boolean); // ['api','support', ...]
  const sub = (segs[2] || '').toLowerCase();
  const sub2 = (segs[3] || '').toLowerCase();

  try {
    if (req.method === 'POST' && sub === 'ask') return secure(await postAsk(req, st));
    if (req.method === 'POST' && sub === 'ticket') return secure(await postTicket(req, st));
    if (req.method === 'GET' && sub === 'my-tickets') return secure(await getMyTickets(req, st));
    if (req.method === 'POST' && sub === 'reply') return secure(await postUserReply(req, st));
    if (req.method === 'POST' && sub === 'rate') return secure(await postRate(req, st));

    if (sub === 'staff') {
      const auth = await requireStaff(req, st);
      if (auth.err) return secure(auth.err);
      const { acct: staff } = auth;
      if (req.method === 'GET' && sub2 === 'tickets') return secure(await staffListTickets(st));
      if (req.method === 'GET' && sub2 === 'ticket') return secure(await staffGetTicket(req, st));
      if (req.method === 'POST' && sub2 === 'reply') return secure(await staffReply(req, st, staff));
      if (req.method === 'POST' && sub2 === 'assign') return secure(await staffAssign(req, st, staff));
      if (req.method === 'POST' && sub2 === 'update') return secure(await staffUpdate(req, st));
      if (req.method === 'POST' && sub2 === 'ai-draft') return secure(await staffAiDraft(req, st));
    }

    return secure(j(404, { ok: false, error: 'not-found' }));
  } catch (e) {
    return secure(j(500, { ok: false, error: 'server-error' }));
  }
};
