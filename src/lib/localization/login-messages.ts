export const languageOptions = [
  { locale: "en", name: "English" },
  { locale: "es", name: "Español" },
  { locale: "pt-BR", name: "Português (Brasil)" },
  { locale: "zh-Hans", name: "简体中文" },
] as const;

export type Locale = (typeof languageOptions)[number]["locale"];
export const defaultLocale: Locale = "en";
export const localeStorageKey = "strada-interface-language";

export function isLocale(value: unknown): value is Locale {
  return languageOptions.some(({ locale }) => locale === value);
}

export function resolveLocale(value: unknown): Locale {
  return isLocale(value) ? value : defaultLocale;
}

const english = {
  language: "Language",
  instructions: "Sign in with your assigned fulfillment account. Access is managed by your business owner.",
  confirmationRequired: "Confirm your email before signing in. Open the newest confirmation email. If it is missing, return to your original invitation and choose Resend confirmation email.",
  invalid: "Sign-in details could not be verified. Check your email and password.",
  unavailable: "Sign-in is unavailable. Ask your administrator to check the independent project's Auth configuration.",
  email: "Email",
  password: "Password",
  submit: "Sign in",
};

type LoginMessages = Record<keyof typeof english, string>;
export type LoginMessage = keyof LoginMessages;

export const loginMessages: Record<Locale, LoginMessages> = {
  en: english,
  es: {
    language: "Idioma",
    instructions: "Inicia sesión con la cuenta de logística que te asignaron. El propietario de tu empresa administra el acceso.",
    confirmationRequired: "Confirma tu correo antes de iniciar sesión. Abre el mensaje de confirmación más reciente. Si no lo tienes, vuelve a tu invitación original y selecciona Reenviar correo de confirmación.",
    invalid: "No se pudieron verificar los datos de inicio de sesión. Revisa tu correo electrónico y contraseña.",
    unavailable: "No se puede iniciar sesión en este momento. Pide a tu administrador que revise la configuración de autenticación del proyecto independiente.",
    email: "Correo electrónico",
    password: "Contraseña",
    submit: "Iniciar sesión",
  },
  "pt-BR": {
    language: "Idioma",
    instructions: "Entre com a conta de logística que foi atribuída a você. O proprietário da sua empresa gerencia o acesso.",
    confirmationRequired: "Confirme seu e-mail antes de entrar. Abra a mensagem de confirmação mais recente. Se não a encontrar, volte ao convite original e escolha Reenviar e-mail de confirmação.",
    invalid: "Não foi possível verificar os dados de acesso. Confira seu e-mail e sua senha.",
    unavailable: "Não é possível entrar no momento. Peça ao administrador para verificar a configuração de autenticação do projeto independente.",
    email: "E-mail",
    password: "Senha",
    submit: "Entrar",
  },
  "zh-Hans": {
    language: "语言",
    instructions: "请使用分配给您的履约账户登录。访问权限由您的企业所有者管理。",
    confirmationRequired: "登录前请先确认电子邮箱。打开最新的确认邮件。如果未收到，请返回原始邀请并选择重新发送确认邮件。",
    invalid: "无法验证登录信息。请检查电子邮箱地址和密码。",
    unavailable: "暂时无法登录。请联系管理员检查独立项目的身份验证配置。",
    email: "电子邮箱",
    password: "密码",
    submit: "登录",
  },
};
