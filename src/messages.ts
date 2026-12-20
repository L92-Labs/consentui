import { extraLocales } from "./extra-locales.js";
import type { Purpose } from "./core.js";
export type Messages = Record<
  | Purpose
  | "title"
  | "intro"
  | "accept"
  | "reject"
  | "edit"
  | "save"
  | "settings"
  | "policy"
  | "cancel"
  | "locked",
  string
>;
export const translations = {
  ...extraLocales,
  ar: {
    title: "خصوصيتك",
    intro: "هل تسمح لنا باستخدام ملفات تعريف الارتباط وأدوات التتبع الاختيارية؟",
    accept: "قبول الكل",
    reject: "رفض الكل",
    edit: "تخصيص",
    save: "حفظ الاختيارات",
    settings: "إعدادات الخصوصية",
    policy: "سياسة الخصوصية",
    cancel: "إلغاء",
    analytics: "التحليلات — قياس الزيارات واستخدام الميزات",
    replay: "إعادة تشغيل الجلسة — تسجيل نشاط الشاشة والتفاعلات",
    preferences: "التفضيلات — تذكّر الإعدادات للزيارات القادمة",
    marketing: "التسويق — تخصيص الإعلانات وقياس أداء الحملات",
    locked: "تمنع إشارة التحكم العالمي في الخصوصية (GPC) التسويق.",
  },
  he: {
    title: "הפרטיות שלך",
    intro: "האם מותר לנו להשתמש בקובצי עוגיות ובכלי מעקב שאינם הכרחיים?",
    accept: "אישור הכול",
    reject: "דחיית הכול",
    edit: "התאמה אישית",
    save: "שמירת הבחירות",
    settings: "הגדרות פרטיות",
    policy: "מדיניות פרטיות",
    cancel: "ביטול",
    analytics: "ניתוח נתונים — מדידת ביקורים ושימוש בתכונות",
    replay: "שחזור ביקור — הקלטת הפעילות במסך והאינטראקציות",
    preferences: "העדפות — שמירת הגדרות לביקורים הבאים",
    marketing: "שיווק — התאמת מודעות ומדידת ביצועי קמפיינים",
    locked: "אות בקרת הפרטיות הגלובלית (GPC) חוסם שימוש למטרות שיווק.",
  },
  "pt-BR": {
    title: "Sua privacidade",
    intro: "Podemos usar cookies e ferramentas de rastreamento opcionais?",
    accept: "Aceitar tudo",
    reject: "Recusar tudo",
    edit: "Personalizar",
    save: "Salvar escolhas",
    settings: "Privacidade",
    policy: "Política de privacidade",
    cancel: "Cancelar",
    analytics: "Análise — medir visitas e uso de recursos",
    replay: "Gravação da sessão — registrar a tela e interações",
    preferences: "Preferências — lembrar suas configurações",
    marketing: "Marketing — personalizar anúncios e medir campanhas",
    locked: "O Global Privacy Control bloqueia o marketing.",
  },
  en: {
    title: "Your privacy",
    intro: "May we use optional cookies and tracking tools?",
    accept: "Accept all",
    reject: "Reject all",
    edit: "Customize",
    save: "Save choices",
    settings: "Privacy settings",
    policy: "Privacy policy",
    cancel: "Cancel",
    analytics: "Analytics — measure visits and feature use",
    replay: "Session replay — record screen activity and interactions",
    preferences: "Preferences — remember settings across visits",
    marketing: "Marketing — personalize ads and measure campaigns",
    locked: "Global Privacy Control keeps marketing off.",
  },
  fr: {
    title: "Votre confidentialité",
    intro: "Acceptez-vous les cookies et traceurs facultatifs ?",
    accept: "Tout accepter",
    reject: "Tout refuser",
    edit: "Personnaliser",
    save: "Enregistrer",
    settings: "Confidentialité",
    policy: "Politique de confidentialité",
    cancel: "Annuler",
    analytics: "Statistiques — mesurer les visites et les usages",
    replay: "Relecture de session — enregistrer l’écran et les interactions",
    preferences: "Préférences — mémoriser les réglages entre les visites",
    marketing:
      "Marketing — personnaliser les publicités et mesurer les campagnes",
    locked: "Global Privacy Control désactive le marketing.",
  },
  es: {
    title: "Tu privacidad",
    intro:
      "¿Aceptas el uso de cookies y herramientas de seguimiento opcionales?",
    accept: "Aceptar todo",
    reject: "Rechazar todo",
    edit: "Personalizar",
    save: "Guardar selección",
    settings: "Privacidad",
    policy: "Política de privacidad",
    cancel: "Cancelar",
    analytics: "Analítica — medir visitas y uso",
    replay: "Grabación de sesión — registrar la pantalla y las interacciones",
    preferences: "Preferencias — recordar la configuración entre visitas",
    marketing: "Marketing — personalizar anuncios y medir campañas",
    locked: "Global Privacy Control desactiva el marketing.",
  },
  de: {
    title: "Deine Privatsphäre",
    intro: "Dürfen wir optionale Cookies und Tracking-Technologien verwenden?",
    accept: "Alle akzeptieren",
    reject: "Alle ablehnen",
    edit: "Anpassen",
    save: "Auswahl speichern",
    settings: "Datenschutz",
    policy: "Datenschutzerklärung",
    cancel: "Abbrechen",
    analytics: "Analyse — Besuche und Nutzung messen",
    replay:
      "Sitzungsaufzeichnung — Bildschirmaktivität und Interaktionen aufzeichnen",
    preferences: "Einstellungen — Auswahl für spätere Besuche speichern",
    marketing: "Marketing — Werbung personalisieren und Kampagnen messen",
    locked: "Global Privacy Control deaktiviert Marketing.",
  },
  "zh-Hant": {
    title: "您的隱私",
    intro: "您是否同意使用非必要的 Cookie 和追蹤工具？",
    accept: "全部接受",
    reject: "全部拒絕",
    edit: "自訂",
    save: "儲存選擇",
    settings: "隱私設定",
    policy: "隱私權政策",
    cancel: "取消",
    analytics: "分析 — 衡量造訪次數與功能使用情況",
    replay: "工作階段重播 — 記錄畫面與操作",
    preferences: "偏好設定 — 記住您的使用偏好",
    marketing: "行銷 — 個人化廣告並衡量成效",
    locked: "Global Privacy Control 已停用行銷功能。",
  },
  ja: {
    title: "プライバシー設定",
    intro: "任意の Cookie とトラッキングツールの使用を許可しますか？",
    accept: "すべて許可",
    reject: "すべて拒否",
    edit: "カスタマイズ",
    save: "選択を保存",
    settings: "プライバシー設定",
    policy: "プライバシーポリシー",
    cancel: "キャンセル",
    analytics: "分析 — 訪問数と機能の利用状況を測定",
    replay: "セッションリプレイ — 画面と操作を記録",
    preferences: "設定 — 次回の訪問時にも設定を保持",
    marketing: "マーケティング — 広告の最適化と効果測定",
    locked: "Global Privacy Control によりマーケティングは無効です。",
  },
  ko: {
    title: "개인정보 보호",
    intro: "선택적 쿠키 및 추적 도구 사용에 동의하시나요?",
    accept: "모두 허용",
    reject: "모두 거부",
    edit: "맞춤 설정",
    save: "선택 저장",
    settings: "개인정보 설정",
    policy: "개인정보 처리방침",
    cancel: "취소",
    analytics: "분석 — 방문 및 기능 사용 측정",
    replay: "세션 재생 — 화면 활동 및 상호작용 기록",
    preferences: "환경설정 — 다음 방문 시 설정 유지",
    marketing: "마케팅 — 광고 개인화 및 캠페인 측정",
    locked: "Global Privacy Control에 의해 마케팅이 차단됩니다.",
  },
} satisfies Record<string, Messages>;
export type Locale = keyof typeof translations;
export function resolveLocale(locale: Locale | "auto" = "en"): Locale {
  if (locale !== "auto")
    return Object.hasOwn(translations, locale) ? locale : "en";
  for (const tag of navigator.languages) {
    if (/^pt-PT/i.test(tag)) return "pt-PT";
    if (/^pt(-|$)/i.test(tag)) return "pt-BR";
    if (/^no(-|$)/i.test(tag)) return "nb";
    if (/^zh-(TW|HK|MO|Hant)/i.test(tag)) return "zh-Hant";
    if (/^zh(-|$)/i.test(tag)) return "zh-Hans";
    const lang = tag.split("-")[0].toLowerCase();
    if (Object.hasOwn(translations, lang)) return lang as Locale;
  }
  return "en";
}
