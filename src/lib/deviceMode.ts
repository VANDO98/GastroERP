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

/**
 * Prepara un contenedor dedicado `#gastro-print-root` directo en `document.body` (ocultando `#root`
 * en `@media print` para evitar espacios vacíos y recortes) y dispara impresión nativa o de navegador.
 */
export function triggerDocumentPrint(jobName = 'GastroERP_Comprobante'): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const areas = Array.from(document.querySelectorAll('#root .gastro-print-area'));
  const sourceArea = areas[areas.length - 1] as HTMLElement | undefined;

  if (sourceArea) {
    let printRoot = document.getElementById('gastro-print-root');
    if (!printRoot) {
      printRoot = document.createElement('div');
      printRoot.id = 'gastro-print-root';
      document.body.appendChild(printRoot);
    }
    printRoot.innerHTML = '';

    const canvases = Array.from(sourceArea.querySelectorAll('canvas'));
    if (canvases.length > 0) {
      canvases.forEach((canvas, idx) => {
        try {
          const img = document.createElement('img');
          img.src = canvas.toDataURL('image/png');
          img.alt = canvas.getAttribute('aria-label') || `Página ${idx + 1}`;
          img.className = 'gastro-print-pdf-page';
          printRoot?.appendChild(img);
        } catch {
          // ignorar canvas vacío o inaccesible
        }
      });
    } else {
      const clone = sourceArea.cloneNode(true) as HTMLElement;
      clone.classList.remove('gastro-print-area', 'max-h-[75vh]', 'overflow-y-auto');
      clone.style.maxHeight = 'none';
      clone.style.overflow = 'visible';
      printRoot.appendChild(clone);
    }
  }

  const bridge = (
    window as unknown as {
      GastroAndroidBridge?: { printCurrentPage?: (name?: string) => void };
    }
  ).GastroAndroidBridge;
  if (bridge?.printCurrentPage) {
    bridge.printCurrentPage(jobName);
    return;
  }
  window.print();
}
