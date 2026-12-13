/**
 * Detecta si la aplicación se está ejecutando en modo móvil / app Android (/movil, ?app=android o WebView nativo).
 */
export function detectAndroidAppMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const path = window.location.pathname.toLowerCase();
    if (
      path === '/movil' ||
      path.startsWith('/movil/') ||
      path === '/mobile' ||
      path.startsWith('/mobile/')
    ) {
      return true;
    }
    const params = new URLSearchParams(window.location.search);
    const appParam = (params.get('app') || '').toLowerCase();
    if (appParam === 'android' || appParam === 'movil' || appParam === 'mobile') {
      return true;
    }
    if (navigator.userAgent.includes('GastroPOSAndroid')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
