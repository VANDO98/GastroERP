# 🍽️ GastroERP — POS, KDS, Inventario FIFO, Facturación Electrónica SUNAT, App Móvil & Bóveda SQLCipher

> **Plataforma Integral de Punto de Venta (POS), Pantalla de Cocina/Barra (KDS), Facturación Electrónica SUNAT (APISUNAT v3 Offline-First), Carga Masiva Excel, Interfaz Móvil & App Android, Recetas BOM con Presentaciones de Servido, Inventario Valorizado FIFO, Reportes Gerenciales (BCG / ABC / ROP) y Seguridad Cifrada con SQLCipher 4 y RBAC de 5 Roles (incluyendo `MASTER_TECH`).**

---

## 🌟 Descripción General

**GastroERP** es una solución *open-source*, **local-first** y dirigida 100 % por base de datos para restaurantes, fuentes de soda, juguerías, cafeterías, heladerías y pastelerías en Perú.

Toda la operación —mesas, zonas, líneas de carta, categorías, recetas finales, subrecetas base, presentaciones de servido, insumos, presentaciones de compra, toppings, ventas, turnos de caja, comprobantes electrónicos (`00`, `01`, `03`, `07`, `08`, `09`), caché de padrón SUNAT/RENIEC y bitácora de auditoría— se almacena en **SQLite cifrado con SQLCipher 4** (`data/erp_database.sqlite`), sincronizando cambios en tiempo real entre caja, barra y salón mediante **Socket.io**.

> **¿Cómo funciona al clonar este repositorio público?**  
> El archivo `.gitignore` excluye por completo `data/`, `.env`, `*.sqlite*`, `vault.key.json`, `Documentacion Apisunat/`, respaldos y artefactos compilados (`dist/`, `dist-apk/`, `*.apk`). Además, los archivos iniciales en `src/data/initial*.ts` están vacíos por diseño (cero recetas ni insumos quemados en código). Quien clone el proyecto parte con una base 100 % en blanco: al iniciar por primera vez define **su propia Contraseña Maestra**, genera **su propia bóveda cifrada SQLCipher**, recibe **su propio Código de Emergencia** y se siembran los usuarios iniciales para configurar el local, cargar catálogos (manualmente o vía plantillas Excel `.xlsx`) y conectar opcionalmente APISUNAT.

---

## 🚀 Módulos del Sistema

### 1. 🧾 Facturación Electrónica SUNAT (`APISUNAT v3` — Offline-First)
Módulo fiscal dedicado (`BillingModule.tsx`, `server/billing/*`), separado del flujo rápido de mozo/almacén y gobernado por el rol técnico **`MASTER_TECH`**:

- **Modos Operativos de Caja:**
  - `INTERNAL_ONLY` (`NullProvider`): emite **Notas de Venta (`00`)** internas sin envío a SUNAT.
  - `HYBRID`: permite emitir Notas de Venta (`00`) canjeables luego a Boleta/Factura, o emitir directamente Boleta (`03`) / Factura (`01`).
  - `FISCAL_STRICT`: exige emisión fiscal electrónica en todo cobro.
- **Regímenes Tributarios del Emisor (`taxRegime`):**
  - **Régimen General / MYPE Tributario / RER (`GENERAL`):** IGV **18 %**.
  - **MYPE Restaurantes 2026 (`MYPE_RESTAURANTE` — Ley 31556 / 32387):** IGV **10.50 %**.
  - **Nuevo RUS (`NRUS`):** **0 % IGV** en ventas (`tipo_operacion: 0113` en Boletas electrónicas, sin desglose de IGV en detalle de tickets ni en reportes de ventas, sin habilitar Facturas).
  - La tasa y el régimen configurados impactan de manera consistente el cálculo en `taxCalculator.ts`, el cobro en POS (`AppContext.tsx`), el detalle en **Ventas & Caja**, el ticket térmico 80mm y los **Reportes** (pantalla, Excel y PDF).
- **Afectación Tributaria por Producto & Cortesías:**
  - Cada producto/receta define su afectación tributaria (`10` Gravado, `20` Exonerado, `30` Inafecto), configurable desde el editor de recetas y en la plantilla de carga masiva Excel (`1_Recetas_Ficha`).
  - Opción **Cortesía / Operación Gratuita (`S/ 0.00`)** en el modal de cobro POS (cuando el switch `enableFreeAndExempt` está activo).
- **Comprobantes, Anulaciones, Canje y Reemisión:**
  - Emisión atómica con asignación correlativa transaccional en SQLite (`BillingOrchestrator.ts`) y cola automática de reintentos en segundo plano cada 60s para caídas temporales de internet (`BillingQueueWorker.ts`).
  - **Canje de Nota de Venta (`00` → `03`/`01`)** sin duplicar órdenes ni volver a descontar Kárdex (`POST /api/billing/documents/:id/convert`).
  - **Anulación y Reemisión (`void-and-reissue`):** previa validación por PIN de supervisor (`admin` o `master_tech`), emite Nota de Crédito (`07`), Comunicación de Baja (`voided`) o Resumen Diario (`daily-summary`), y abre/emite de inmediato el nuevo comprobante corregido.
  - **Reintento y Verificación de Estado:** consulta directa a `/api/v3/status` de APISUNAT para confirmar aceptación SUNAT, descargar **PDF**, **XML**, **CDR** e imprimir ticket térmico **80mm** con **QR SVG** generado localmente (`src/lib/qrSvg.ts`).
- **Módulos Fiscales Opcionales por *Feature Flags* (`MASTER_TECH`):**
  Activables/desactivables mediante switches en **Configuración → Fiscal & SUNAT** (`FiscalSettingsPanel.tsx`):
  1. **Operaciones Gratuitas y Exoneradas/Inafectas (`enableFreeAndExempt`)**
  2. **Notas de Crédito (`07`) y Débito (`08`) (`enableCreditAndDebitNote`)**
  3. **Facturación Corporativa / Detracciones / Cuotas Crédito (`enableCorporateBilling`)**
  4. **Guías de Remisión Electrónica Remitente (`09`, serie API `T001`, `enableDispatchGuides`):** soporta creación directa desde una Boleta o Factura existente prellenando destinatario, ruta y `documentos_relacionados`.
  5. **SIRE Bidireccional, Tipo de Cambio SBS e Importación de Compras SUNAT (`enableSireAndQueries`):** conciliación cruzada **SUNAT ↔ ERP** (`sireService.ts`) mostrando tanto documentos registrados en SUNAT pendientes en el ERP como facturas del ERP aún no reflejadas en SUNAT.
- **Padrón Híbrido DNI/RUC + Caché Verificada SQLite (`fiscal_directory`):**
  - Consulta integrada a **`apis.net.pe`** o **`apiperu.dev`** (token cifrado AES-256-GCM en `fiscal_config`), con almacenamiento en la tabla `fiscal_directory` (caché permanente para DNI y 90 días para RUC) para evitar consumo repetido de cuota externa y operar offline ante caídas de red.
  - Sanitización estricta de dígitos y longitudes (`src/lib/docSanitizer.ts`: DNI 8 dígitos, RUC 11 dígitos) y protección anti-sobrescritura para no pisar nombres verificados por RENIEC/SUNAT con tipeo manual.
  - **Autocompletado del RUC Emisor:** al ingresar un RUC de 11 dígitos en **Fiscal & SUNAT**, rellena automáticamente Razón Social, Nombre Comercial (si está vacío), Domicilio Fiscal y Ubigeo (6 dígitos).
- **Control de Series, Backups Automáticos y Resincronización:**
  - Series editables mientras `current_correlative === 0` para migraciones desde otro sistema.
  - Generación automática de **respaldo cifrado** al cerrar cada turno de **Caja Z** (`backupService.ts`).
  - Al restaurar una base de datos antigua (operación restringida a `MASTER_TECH`), activa bandera de **resincronización de correlativos** (`CorrelativeResyncModal.tsx`) para evitar colisiones o saltos frente a los últimos comprobantes ya enviados a SUNAT.

### 2. 🛒 POS Salón & Caja
- **Apertura Obligatoria de Caja:** bloquea el envío de comandas y cobros cuando no hay un turno abierto en **Ventas & Caja** (validado en UI, contexto y backend `400 CASH_SHIFT_CLOSED`).
- **Salón, Unir Mesas y Traslado Seguro:** mapa visual por zonas (`Salón`, `Terraza`, `Barra`, `Para Llevar`), unión temporal de mesas con liberación automática al cobrar y traslado de cuenta entre mesas libres.
- **Modo 86 por Producto:** pausa y reactivación inmediata de platos agotados durante el turno (`PATCH /api/menu-config/products/:productId/active`).
- **Presentaciones de Servido con Multiplicador BOM:** cada producto admite presentaciones (`Vaso`, `Jarra 1/2 Lt`, `Jarra 1 Lt`, `Plato`, `Para llevar`, etc.) con **multiplicador proporcional de insumos (`bomMultiplier`)** que ajusta en tiempo real el descuento de Kárdex FIFO y el *Food Cost*, acompañado de ilustraciones dinámicas (`plato`, `vaso`, `jarra`, `llevar`).
- **Cobros y Documentos:** pre-cuenta, división de cuenta, registro validado de **Efectivo**, **Yape/Plin**, **Tarjeta** o **Pago Mixto** y selección directa de **Nota de Venta (`00`)**, **Boleta (`03`)** o **Factura (`01`)** con búsqueda por padrón.

### 3. 💵 Ventas & Caja (`SalesHistoryModule.tsx`)
- **Vista Diferenciada por Rol:** los cajeros y mozos ven el historial limpio (ticket, hora local, mesa/canal, método de pago, resumen de ítems, estado SUNAT del comprobante y venta total), manteniendo ocultos **COGS**, **Ganancia S/** y **Food Cost %** para `admin` y `master_tech`.
- **Acciones Rápidas de Comprobante en Lista:** botones directos para abrir **PDF oficial**, reimprimir ticket **80mm**, **Canjear CPE** (`00` → `03`/`01`) o **Modificar (PIN)** (anular y reemitir sin entrar al módulo fiscal completo).
- **Filtros en Hora Local y Scroll Global:** cálculo de fechas **Hoy**, **Ayer**, **Últimos 7 días**, **Este mes** y **Personalizado** en calendario local (evitando desfases UTC después de las 19:00 en Perú) y desplazamiento general fluido en toda la ventana.

### 4. 📊 Carga Masiva por Excel (`.xlsx`)
- Generación de **plantillas Excel descargables con formato profesional** (`BulkExcelImportModal.tsx` y `bulkCatalogMapper.ts`):
  - **Insumos:** categorías, unidad, stock mínimo/máximo, afectación IGV en compras y presentaciones de compra.
  - **Recetas (BOM):** líneas, categorías, precio de venta, afectación tributaria SUNAT (`10`/`20`/`30`), ficha técnica de insumos (`1_Recetas_Ficha`) y presentaciones de servido (`bomMultiplier`).
  - Encabezados con leyenda visual e indicadores en rojo/`*` para campos obligatorios, validación previa antes de persistir y soporte para sobrescribir o conservar filas de ejemplo.

### 5. 📱 Interfaz Móvil Dedicada & App Android (`MobileAppShell` + `android-app/`)
- Vista táctil enfocada en **POS** y **KDS Barra**, manteniendo ilustraciones `Colorfigures` de mesas/vasos y tipografía legible para celulares, cargada bajo demanda con `React.lazy` + `Suspense`.
- Proyecto nativo Android en `android-app/` (Kotlin/WebView LAN) para compilar el APK en red local (`dist-apk/` ignorado por Git).

### 6. ⏱️ KDS Pantalla de Barra, Recetas BOM, Inventario FIFO & Reportes Inteligentes
- **KDS Barra:** recepción instantánea por WebSockets con indicador `< 3 min`, filtro por estación, alternancia fruta fresca / pulpa de rescate y modo **Solo visualización** para `Mozo`.
- **Recetas (BOM) & Subrecetas Base:** modularizadas en `src/components/recipes/` y `src/lib/ingredientHelpers.ts` con separación de comestibles y descartables, *Food Cost* en vivo e infografía `<ColorFigure />`.
- **Inventario Maestro & Kárdex FIFO:** lotes cronológicos puros en `src/lib/fifoEngine.ts`, mermas, órdenes de producción (`src/components/production/`), compras rápidas, facturas ERP, órdenes de compra y proveedores.
- **Reportes Gerenciales (`ReportsModule.tsx`):** **Ventas & Ingeniería de Menú (Matriz BCG)**, **Demanda ABC & Punto de Reposición (ROP)**, **Inventario FIFO & Mermas** y **Compras, Proveedores & IGV**, exportables a **Excel (`.xlsx`)**, **CSV** y **PDF imprimible** respetando el régimen tributario activo.

---

## 🔐 Seguridad, Bóveda SQLCipher y Matriz RBAC

- **Cifrado en Reposo (*Envelope Encryption*):** `better-sqlite3-multiple-ciphers` (**SQLCipher 4**) cifra la base en disco con una DEK aleatoria de 256 bits, envuelta en `data/vault.key.json` en dos ranuras (`scrypt` + `AES-256-GCM`) para **Contraseña Maestra** y **Código de Emergencia**.
- **Bóveda Sellada en Arranque:** todas las rutas `/api/*` responden `503 VAULT_LOCKED` hasta desbloquear en RAM desde `localhost`, con bloqueo anti-fuerza bruta progresivo al tercer fallo (`429` + `lockedOutSeconds`).
- **Separación Estricta Negocio vs. Soporte Técnico (`MASTER_TECH`):**
  - El `admin` (dueño) gestiona catálogo, inventario, personal, reportes, emisión/anulación de comprobantes y datos comerciales básicos (`nombre comercial`, `teléfono`, `correo`, `notas`), pero **no puede** alterar RUC, Razón Social, Domicilio Fiscal, Régimen Tributario, Series, Credenciales APISUNAT/Padrón, switches fiscales ni restaurar backups (`403 Forbidden`).
  - Los secretos (`api_token`, `padron_token`) se cifran con AES-256-GCM en `vaultService.ts` y nunca viajan en texto plano al navegador (solo valores enmascarados tipo `••••89AF`).
- **Bitácora Inmutable (`auditLogger.ts`):** registra eventos de seguridad, cambios fiscales (`FISCAL_CONFIG_UPDATED`), emisiones/anulaciones SUNAT, aperturas/cierres de Caja Z y movimientos de inventario, verificados por `server/scripts/security_audit_smoke.ts`.

### Matriz de Roles RBAC (UI + Backend `requirePermission` / `requireRoles`)

| Módulo / Acción operativa | 🛠️ Master Tech | 👑 Admin | 💵 Caja | 🧑‍🍳 Mozo | 🥤 Barra |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **POS — Tomar pedidos y enviar a barra (con caja abierta)** | ✅ | ✅ | ✅ | ✅ | ❌ |
| **POS — Cobrar cuenta / Emitir Boleta, Factura o Nota de Venta** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **POS — Modo 86 (pausar/reactivar platos agotados)** | ✅ | ✅ | ✅ | ❌ | ✅ |
| **KDS Barra — Ver cola / Despachar ítems / Cambiar pulpa** | ✅ | ✅ | ✅ *(ver)* | 👀 *(ver)* | ✅ |
| **Ventas & Caja — Historial completo con COGS, Ganancia y Márgenes** | ✅ | ✅ | ❌ *(oculto)* | ❌ *(oculto)* | ❌ |
| **Ventas & Caja — Descargar PDF, 80mm, Canjear CPE y Modificar (PIN)** | ✅ | ✅ | ✅ | ❌ | ❌ |
| **Facturación SUNAT — Ver panel CPE, Notas de Crédito/Débito, GRE y SIRE** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Producción, Mermas & Compras Rápidas** | ✅ | ✅ | ✅ *(compras)* | ❌ | ✅ *(prod.)* |
| **Recetas BOM, Carga Masiva Excel, Toppings, Combos, Insumos, Kárdex, OC** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Reportes Inteligentes (BCG, ABC/ROP, Rentabilidad, Compras)** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Configuración — Datos comerciales básicos y Usuarios/PINs operativos** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Configuración — RUC, Razón Social, Régimen, Series, API SUNAT/Padrón, Switches y Restaurar Backups** | ✅ | ❌ *(oculto / 403)* | ❌ | ❌ | ❌ |

---

## 🎨 Experiencia Visual & `Colorfigures`

- **Temas Activos:** **Modo Día (`light`)** y **Modo Papel & Tinta (`paper`)** con tipografía `Bricolage Grotesque` + `DM Mono` y **5 paletas frutales dinámicas** (`Papaya`, `Mango`, `Menta`, `Arándano`, `Chicha`).
- **Modo Nocturno (`dark`):** su selección está temporalmente **desactivada** en barra superior, shell móvil y Ajustes conservando intacto su código en el proyecto.
- **Widgets e Iconografía (`SodaIcons` + `ColorFigure`):** `foodCostCup`, `blenderTimer`, `sodaTable` y `cupSizes`.

---

## 🛠️ Tecnologías Empleadas

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite 8 | Interfaz modular responsive con `React.lazy` y tipado estricto |
| **Estilos & Visualización** | Tailwind CSS 3 + Motor `Colorfigures` | Temas Día / Papel & Tinta, paletas frutales, QR SVG e ilustraciones 3D |
| **Backend** | Node.js + Express 5 | Enrutadores modulares por dominio, RBAC + permisos granulares, sesiones `HttpOnly` |
| **Facturación & Padrón** | APISUNAT v3 + `apis.net.pe` / `apiperu.dev` | Emisión CPE (`01/03/07/08/09`), cola de reintentos, SIRE y caché de padrón |
| **Tiempo Real** | Socket.io 4 | Sincronización POS/KDS/Caja, estado de documentos SUNAT y revocación de sesiones |
| **Base de Datos & Cifrado** | SQLCipher 4 (`better-sqlite3-multiple-ciphers`, WAL) | Almacenamiento ACID cifrado en disco + *Envelope Encryption* AES-256-GCM |
| **Calidad & Seguridad** | `oxlint` + `security_audit_smoke.ts` | Linting estático y batería E2E automatizada de seguridad, RBAC y facturación |

---

## ⚙️ Arquitectura del Proyecto

```
├── android-app/                             # App nativa Android (WebView táctil para POS / KDS en LAN)
├── data/                                    # Persistencia local cifrada (.gitignore, privada por instalación)
│   ├── erp_database.sqlite                  # Base de datos cifrada SQLCipher 4
│   ├── vault.key.json                       # Sobres AES-256-GCM (Contraseña Maestra + Código de Emergencia)
│   └── backups/                             # Respaldos cifrados manuales y automáticos al cierre de Caja Z
├── docs/                                    # Guías internas de despliegue LAN y migración de bóveda
├── scripts/
│   ├── iniciar-gastroerp.ps1                # Lanzador Windows (puertos, salud /api/vault/status y logs)
│   └── detener-gastroerp.ps1                # Cierre limpio de procesos locales
├── server/
│   ├── auth/
│   │   ├── authService.ts                   # Hash scrypt de PINs, sesiones HttpOnly y verificación de PIN supervisor
│   │   └── permissions.ts                   # Matriz RBAC de 5 roles y middleware requirePermission()
│   ├── billing/
│   │   ├── adapters/
│   │   │   ├── ApiSunatAdapter.ts           # Cliente REST APISUNAT v3 (/documents, /voided, /daily-summary, /status)
│   │   │   └── NullProvider.ts              # Modo interno sin conexión SUNAT
│   │   ├── BillingOrchestrator.ts           # Asignación atómica de series, emisión, canje y void-and-reissue
│   │   ├── BillingQueueWorker.ts            # Worker cada 60s para reintentos offline de PENDING_SEND
│   │   ├── dispatchService.ts               # Guías de Remisión Remitente (09) vinculadas a Boleta/Factura
│   │   ├── padronService.ts                 # Consulta híbrida DNI/RUC + caché SQLite fiscal_directory (incluye Ubigeo)
│   │   ├── sireService.ts                   # Conciliación SIRE bidireccional (SUNAT ↔ ERP), TC SBS y compras SUNAT
│   │   ├── taxCalculator.ts                 # Desglose preciso por régimen (18%, 10.5%, 0%) y afectación (10/20/30)
│   │   └── types.ts                         # Contratos IBillingProvider y DTOs fiscales
│   ├── db/
│   │   ├── database.ts                      # Apertura SQLCipher en RAM, migraciones idempotentes y esquema completo
│   │   ├── seed.ts                          # Inicialización vacía de tablas operativas
│   │   └── seed_linked_subrecipes.ts        # Utilidad opcional de sembrado de subrecetas
│   ├── routes/
│   │   ├── api.ts                           # Orquestador principal de enrutadores /api/*
│   │   ├── billing.ts                       # Emisión CPE, canje, anulación/reemisión, padrón, GRE y SIRE
│   │   ├── fiscalAdmin.ts                   # Configuración fiscal, series, flags, test de conexión y resincronización
│   │   ├── httpHelpers.ts                   # Middlewares RBAC/sesión, IPs, sockets y mappers
│   │   ├── pos.ts                           # Menú, Modo 86, mesas, órdenes POS y KDS
│   │   ├── inventory.ts                     # Insumos, categorías, compras, mermas, producción y toppings
│   │   ├── reports.ts                       # Bootstrap consolidado, empresa y turnos de Caja Z
│   │   └── security.ts                      # Auth, sesiones JTI, usuarios, bitácora y backups
│   ├── scripts/
│   │   ├── migrate_to_sqlcipher.ts          # Migración CLI manual a SQLCipher
│   │   └── security_audit_smoke.ts          # Batería E2E de bóveda, RBAC, validadores, auditoría y facturación
│   ├── security/
│   │   ├── auditLogger.ts                   # Bitácora inmutable (seguridad, cambios fiscales y operación)
│   │   ├── backupService.ts                 # Respaldos cifrados manuales y automáticos al cierre de turno
│   │   ├── rateLimiter.ts                   # Bloqueo temporal progresivo anti fuerza bruta
│   │   ├── validators.ts                    # Validadores estrictos (órdenes mixtas, caja Z, lotes, mermas)
│   │   └── vaultService.ts                  # Envelope Encryption (scrypt + AES-256-GCM) y cifrado de tokens API
│   └── index.ts                             # Servidor Express + Socket.io + rutas /api/vault/* (puerto 3080)
├── src/
│   ├── components/
│   │   ├── mobile/                          # MobileAppShell (lazy), MobilePosView, MobileKdsView
│   │   ├── pos/                             # PosCartSummaryPanel, PosProductCustomizeModal, PosMergeTablesModal
│   │   ├── production/                      # ProductionHistoryTab, ProductionWastesTab, ProductionDetailModals
│   │   ├── recipes/                         # RecipeCreateModal, RecipeEditModal, ServingOptionsSection
│   │   ├── BillingModule.tsx                # Módulo de Facturación Electrónica, cola de incidencias y canjes
│   │   ├── BillingExtraPanels.tsx           # Paneles de Guías GRE (09) y Conciliación SIRE + TC SBS
│   │   ├── BillingReceiptModal.tsx          # Previsualización e impresión térmica 80mm con QR SVG
│   │   ├── BulkExcelImportModal.tsx         # Generador y cargador masivo de plantillas Excel (.xlsx)
│   │   ├── CorrelativeResyncModal.tsx       # Asistente de resincronización de series post-restauración
│   │   ├── FiscalSettingsPanel.tsx          # Configuración Fiscal & SUNAT, Padrón y Switches (solo MASTER_TECH)
│   │   ├── SalesBillingModals.tsx           # Modales rápidos de Canje CPE y Anulación/Reemisión con PIN
│   │   └── ...                              # PosModule, SalesHistoryModule, ReportsModule, SettingsModule, etc.
│   ├── context/
│   │   ├── AppContext.tsx                   # Provider unificado de estado, tasa fiscal efectiva y WebSockets
│   │   ├── appContextCore.ts                # Contrato tipado y hook retrocompatible useApp()
│   │   └── domainContexts.ts                # Hooks por dominio (POS, Inventario, Catálogo, Caja Z, Seguridad, Tema)
│   ├── data/                                # Estructuras iniciales vacías (initial*.ts, sin datos hardcodeados)
│   ├── lib/
│   │   ├── analyticsEngine.ts               # Motores BCG, ABC/ROP, FIFO y cálculo tributario por régimen
│   │   ├── bulkCatalogMapper.ts             # Mapeo y validación de plantillas Excel de insumos y recetas
│   │   ├── deviceMode.ts                    # Detección de modo escritorio vs. app móvil
│   │   ├── docSanitizer.ts                  # Validación y limpieza estricta de DNI, RUC y documentos
│   │   ├── fifoEngine.ts                    # Motor puro de descuento FIFO para insumos y subrecetas
│   │   ├── ingredientHelpers.ts             # Escandallo BOM, SKU correlativo, Food Cost y Colorfigures data
│   │   ├── qrSvg.ts                         # Generador local de códigos QR SVG sin dependencias externas
│   │   ├── reportExporter.ts                # Exportación Excel (.xlsx), CSV plano y PDF
│   │   ├── servingHelpers.ts                # Multiplicadores BOM y figuras dinámicas por presentación
│   │   └── colorfigures/                    # Motor SVG isométrico y paletas frutales
│   └── services/apiService.ts               # Cliente REST (credentials: include + X-Requested-With)
├── Iniciar-GastroERP.bat                    # Acceso directo en Windows para iniciar el ERP
├── Detener-GastroERP.bat                    # Acceso directo en Windows para detener el ERP
├── .env.example                             # Plantilla de puertos locales (5180 / 3080)
└── package.json                             # Scripts y dependencias
```

---

## 🚀 Puesta en Marcha Local

### Opción Rápida (Windows)
1. Haz doble clic en **`Iniciar-GastroERP.bat`** (o ejecuta `npm run launch`).
2. Para detener ambos procesos limpios, haz doble clic en **`Detener-GastroERP.bat`** (o ejecuta `npm run stop`).

### Instalación Manual
```bash
git clone https://github.com/VANDO98/GastroERP.git
cd GastroERP
npm install
cp .env.example .env
npm run server
# En otra terminal:
npm run dev
```

Al abrir `http://localhost:5180` por primera vez:
1. Define tu **Contraseña Maestra** (≥ 10 caracteres) y guarda el **Código de Emergencia**.
2. Inicia sesión con **Administrador** (`1234`) o **Soporte Técnico Master** (`999999`) y actualiza de inmediato los PINs desde **Configuración → Seguridad & Respaldos**.

---

## 🏪 Configuración para Data Real & Facturación SUNAT

1. **Prepara una bóveda limpia para producción:** detén con `Detener-GastroERP.bat`, respalda o renombra tu `data/` de pruebas (ej. `data_pruebas_backup/`) y vuelve a iniciar para crear la bóveda definitiva de producción con nueva Contraseña Maestra y cambio inmediato de PINs.
2. **Configura parámetros tributarios (`MASTER_TECH`):** en **Configuración → Fiscal & SUNAT**, ingresa el **RUC Emisor** (11 dígitos) para autocompletar Razón Social, Domicilio y Ubigeo vía padrón; elige el **Régimen Tributario** (`GENERAL`, `MYPE_RESTAURANTE` o `NRUS`), define tus series iniciales (`B001`, `F001`, `BC01`, `FC01`, `T001`), el proveedor **APISUNAT** (`SANDBOX` o `PRODUCTION`) y los switches de módulos opcionales.
3. **Carga tu catálogo real (manual o vía Excel):**
   1. **Mesas, categorías de insumos y proveedores.**
   2. **Insumos y recetas BOM** desde el asistente **Carga Masiva Excel** (descargando las plantillas completas `.xlsx`).
   3. **Afectación tributaria (`10`/`20`/`30`)** y **presentaciones de servido** por producto.
4. **Respalda y opera:** genera un primer respaldo cifrado antes de abrir Caja Z; al finalizar cada turno, el sistema creará automáticamente un nuevo respaldo de cierre.

---

## 🧪 Compilación, Lint y Auditoría de Seguridad

```bash
# 1. Linter estático en frontend y backend
npx oxlint src server --quiet

# 2. Compilar TypeScript y bundle de producción
npm run build

# 3. Smoke test de seguridad y facturación E2E sobre directorio temporal aislado (sin tocar data/ real)
# PowerShell:
$tmp = Join-Path $env:TEMP "gastro_smoke_$(Get-Random)"; $env:GASTRO_DATA_DIR=$tmp; $env:SMOKE_PORT="3096"; npx tsx server/scripts/security_audit_smoke.ts; Remove-Item -Recurse -Force $tmp
```

---

## 🌐 Operación en Red Local (LAN) vs. Internet

- **Privacidad en Git:** `.gitignore` mantiene fuera `data/`, `*.sqlite*`, `vault.key.json`, `.env*`, claves, `.apk` y `Documentacion Apisunat/`.
- **Red Local (On-Premise):** conecta celulares con la app Android o navegadores de mozos/barra mediante la IP LAN del servidor (`http://192.168.1.X:5180`), manteniendo las rutas críticas de bóveda (`setup`, `unlock`, `rotate-password`, `reset-admin-pin`) restringidas a `localhost`.
- **Acceso Remoto / HTTPS:** utiliza **Tailscale** o **Cloudflare Tunnel** (con TLS/HTTPS) en lugar de exponer puertos del router directamente.

---

## 📄 Licencia

Proyecto distribuido bajo licencia **MIT**.
