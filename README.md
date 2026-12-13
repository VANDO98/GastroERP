# 🍽️ GastroERP — POS, KDS, Inventario FIFO, App Móvil, Reportes Inteligentes y Bóveda SQLCipher

> **Plataforma Integral de Punto de Venta (POS), Pantalla de Cocina/Barra (KDS), Interfaz Móvil & App Android, Recetas BOM con Presentaciones de Servido, Inventario Valorizado FIFO, Reportes Gerenciales (BCG / ABC / ROP) y Seguridad Cifrada con SQLCipher 4 y WebSockets.**

---

## 🌟 Descripción General

**GastroERP** es una solución *open-source*, **local-first** y dirigida 100 % por base de datos para restaurantes, fuentes de soda, juguerías, cafeterías, heladerías y pastelerías.

Toda la operación —mesas, zonas, líneas de carta, categorías, recetas finales, subrecetas base, presentaciones de servido, insumos, presentaciones de compra, toppings, ventas, turnos de caja y bitácora de auditoría— se almacena en **SQLite cifrado con SQLCipher 4** (`data/erp_database.sqlite`), sincronizando cambios en tiempo real entre caja, barra y salón mediante **Socket.io**.

> **¿Cómo funciona al clonar este repositorio público?**  
> El archivo `.gitignore` excluye por completo `data/`, `.env`, `*.sqlite*`, `vault.key.json`, respaldos y artefactos compilados (`dist/`, `dist-apk/`, `*.apk`). Además, los archivos iniciales en `src/data/initial*.ts` están vacíos por diseño (cero recetas ni insumos quemados en código). Quien clone el proyecto parte con una base 100 % en blanco: al iniciar por primera vez define **su propia Contraseña Maestra**, genera **su propia bóveda cifrada SQLCipher**, recibe **su propio Código de Emergencia** y solo se crean los 4 perfiles base de acceso (`1234`, `2222`, `3333`, `4444`) para ingresar y cargar su catálogo real.

---

## 🚀 Módulos del Sistema

### 1. 🛒 POS Salón & Caja
- **Apertura Obligatoria de Caja:** bloquea el envío de comandas y cobros cuando no hay un turno abierto en **Historial de Ventas & Caja Z** (validado en UI, contexto y backend `400 CASH_SHIFT_CLOSED`).
- **Salón, Unir Mesas y Traslado Seguro:** mapa visual por zonas (`Salón`, `Terraza`, `Barra`, `Para Llevar`), unión temporal de mesas con liberación automática al cobrar y traslado de cuenta entre mesas libres con advertencia si la mesa origen está unida.
- **Modo 86 por Producto:** pausa y reactivación inmediata de platos agotados durante el turno desde el POS sin editar recetas (`PATCH /api/menu-config/products/:productId/active`).
- **Presentaciones de Servido con Multiplicador BOM:** cada producto admite presentaciones (`Vaso`, `Jarra 1/2 Lt`, `Jarra 1 Lt`, `Plato`, `Para llevar`, etc.) con **multiplicador proporcional de insumos (`bomMultiplier`)** que ajusta en tiempo real el descuento de Kárdex FIFO y el *Food Cost*, acompañado de ilustraciones dinámicas escaladas por tipo y tamaño (`plato`, `vaso`, `jarra`, `llevar`).
- **Ranuras Variables, Toppings Maestros y Exclusiones:** selección de variantes vinculadas únicamente a categorías habilitadas como variables, toppings con costo adicional y modificadores de exclusión sin descuento de inventario (ej. *Sin Azúcar*).
- **Cobros y Documentos:** pre-cuenta, división de cuenta y registro validado de **Efectivo**, **Yape/Plin**, **Tarjeta** o **Pago Mixto** (verificación exacta de desglose en servidor).

### 2. 📱 Interfaz Móvil Dedicada & App Android (`MobileAppShell` + `android-app/`)
- Vista táctil enfocada exclusivamente en **POS** y **KDS Barra**, manteniendo ilustraciones `Colorfigures` de mesas/vasos y tipografía legible para celulares.
- Cargada bajo demanda mediante `React.lazy` + `Suspense`, reduciendo el bundle principal de escritorio a `384.83 kB`.
- Proyecto nativo Android en `android-app/` (Kotlin/WebView LAN) para generar el APK en red local (`dist-apk/` ignorado por Git).

### 3. ⏱️ KDS Pantalla de Barra en Tiempo Real
- Recepción instantánea de comandas por WebSockets con indicador de meta operativa (`< 3 min`).
- Control por estación, alternancia entre fruta fresca o pulpa congelada de rescate y modo **Solo visualización** automático para rol `Mozo`.

### 4. 📋 Recetas (BOM) & Subrecetas Base
- Arquitectura modularizada en `src/components/recipes/` y helpers puros de escandallo en `src/lib/ingredientHelpers.ts`.
- Recetas finales y subrecetas semielaboradas (`SUB-xxx`) con separación de insumos comestibles y descartables de despacho, *Food Cost* neto/total en vivo e infografía isométrica `<ColorFigure />`.

### 5. 📦 Inventario Maestro, Presentaciones, Producción & Kárdex Valorizado (FIFO)
- Vista rápida lateral (*Quick Drawer*) y editor completo de insumos con presentaciones de compra, costo mínimo/máximo/promedio ponderado, unidad de control, categoría con herencia de *Lead Time* y vida útil.
- Motor FIFO puro en `src/lib/fifoEngine.ts` para descuento cronológico por lotes tanto en insumos directos como en subrecetas.
- Órdenes de producción y rescate de fruta (`ProductionWasteModule` modularizado en `src/components/production/`), registro de mermas operativas, compras rápidas, facturas ERP, órdenes de compra (OC) y proveedores.

### 6. 📈 Reportes Inteligentes & Exportación Multi-formato
- **Ventas & Ingeniería de Menú (Matriz BCG Gastronómica):** P&L con COGS FIFO real, IGV, arqueo Caja Z, canales, franjas horarias y clasificación (**Estrella**, **Caballito**, **Rompecabezas**, **Perro**) con leyenda explicativa.
- **Demanda (ABC) & Stock Mínimo (ROP):** cálculo de punto de reposición y stock máximo saludable usando nivel de servicio `Z`, *Lead Time* y vida útil (heredable por categoría o editable por insumo).
- **Inventario FIFO & Mermas** y **Compras, Proveedores & IGV**, exportables en desplegable a **Excel (`.xlsx`)**, **CSV plano** y **PDF imprimible**.

---

## 🔐 Seguridad, Bóveda SQLCipher y Auditoría

- **Cifrado en Reposo (*Envelope Encryption*):** `better-sqlite3-multiple-ciphers` (**SQLCipher 4**) cifra la base en disco con una clave aleatoria de 256 bits (**DEK**), envuelta en `data/vault.key.json` en dos ranuras (`scrypt` + `AES-256-GCM`):
  - **Contraseña Maestra:** uso diario y rotación local sin re-cifrar registros.
  - **Código de Emergencia:** clave criptográfica generada una sola vez, con sanitización estricta al imprimir desde `VaultUnlockScreen`.
- **Bóveda Sellada en Arranque:** tras iniciar el servidor Node, todas las rutas `/api/*` responden `503 VAULT_LOCKED` hasta que se desbloquea la bóveda en RAM desde `localhost`. Cuenta con bloqueo anti-fuerza bruta progresivo al tercer fallo (`429` + `lockedOutSeconds`).
- **Acceso Usuario + PIN & Sesiones `HttpOnly`:** selector por usuario + PIN (`4–8` dígitos) sin colisiones aunque dos trabajadores compartan PIN, *rate-limit* independiente por cuenta e IP (`429 + Retry-After`), cookies `HttpOnly; SameSite=Strict` y revocación individual por `JTI` o en lote con desconexión inmediata por WebSocket.
- **Validación Estricta y Bitácora Operativa (`auditLogger.ts`):**
  - Validadores dedicados (`validators.ts` y `CashShiftPanel.tsx`) para apertura/cierre de caja Z, movimientos de caja chica, desglose exacto de pagos mixtos, mermas y lotes FIFO de insumos.
  - Bitácora *append-only* con trazabilidad de seguridad (`VAULT_*`, `AUTH_*`, `ROLE_DENIED`, `BACKUP_CREATED`) y eventos operativos (`CASH_SHIFT_OPENED`, `CASH_SHIFT_CLOSED`, `ORDER_CREATED`, `WASTE_RECORDED`, `INGREDIENTS_SYNCED`), validados en **`17/17` pruebas de `security_audit_smoke.ts`**.

### Matriz de Roles RBAC (UI + Backend `requireRoles`)

| Módulo / Acción operativa | 👑 Admin | 💵 Caja | 🧑‍🍳 Mozo | 🥤 Barra |
| :--- | :---: | :---: | :---: | :---: |
| **POS — Tomar pedidos, enviar a barra (con caja abierta), pre-cuenta** | ✅ | ✅ | ✅ | ❌ |
| **POS — Cobrar cuenta / Anular ítems ya enviados a barra** | ✅ | ✅ | ❌ | ❌ |
| **POS — Modo 86 (pausar/reactivar platos agotados)** | ✅ | ✅ | ❌ | ✅ |
| **KDS Barra — Ver cola de preparación** | ✅ | ✅ | 👀 *(solo ver)* | ✅ |
| **KDS Barra — Despachar ítems / Deshacer / Cambiar pulpa** | ✅ | ✅ | ❌ | ✅ |
| **Historial de Ventas & Caja Z (turnos, movimientos, arqueo)** | ✅ | ✅ | ❌ | ❌ |
| **Producción, Mermas & Stock Mínimo operativo** | ✅ | ✅ | ❌ | ✅ |
| **Compras Rápidas (Móvil) y Facturas de Compra** | ✅ | ✅ | ❌ | ❌ |
| **Recetas BOM, Toppings, Combos, Insumos, Kárdex, OC, Proveedores** | ✅ | ❌ | ❌ | ❌ |
| **Reportes Inteligentes (BCG, ABC/ROP, Rentabilidad)** | ✅ | ❌ | ❌ | ❌ |
| **Configuración, Usuarios/PINs, Bóveda SQLCipher, Sesiones, Backups** | ✅ | ❌ | ❌ | ❌ |

---

## 🎨 Experiencia Visual & `Colorfigures`

- **Temas Activos:** **Modo Día (`light`)** y **Modo Papel & Tinta (`paper`)** con tipografía `Bricolage Grotesque` + `DM Mono` y **5 paletas frutales dinámicas** (`Papaya`, `Mango`, `Menta`, `Arándano`, `Chicha`).
- **Modo Nocturno (`dark`):** su selección está temporalmente **desactivada** en barra superior, shell móvil y Ajustes conservando intacto su código y clases CSS en el proyecto.
- **Widgets e Iconografía (`SodaIcons` + `ColorFigure`):** `foodCostCup`, `blenderTimer`, `sodaTable` y `cupSizes`.

---

## 🛠️ Tecnologías Empleadas

| Capa | Tecnología | Propósito |
| :--- | :--- | :--- |
| **Frontend** | React 19 + TypeScript + Vite 8 | Interfaz modular con carga diferida (`React.lazy`) y tipado estricto |
| **Estilos & Visualización** | Tailwind CSS 3 + Motor `Colorfigures` | Temas Día / Papel & Tinta, paletas frutales e ilustraciones SVG 3D |
| **Backend** | Node.js + Express 5 | Enrutadores modulares por dominio, RBAC, sesiones `HttpOnly` y anti-CSRF |
| **Tiempo Real** | Socket.io 4 | Sincronización POS/KDS y expulsión instantánea de sesiones revocadas |
| **Base de Datos & Cifrado** | SQLCipher 4 (`better-sqlite3-multiple-ciphers`, WAL) | Almacenamiento ACID cifrado en disco + *Envelope Encryption* en RAM |
| **Calidad & Seguridad** | `oxlint` + Smoke Test E2E | Linting estático y batería automatizada de seguridad (`17/17`) |

---

## ⚙️ Arquitectura del Proyecto (Fase 1 Modularizada)

```
├── android-app/                             # App nativa Android (WebView táctil para POS / KDS en LAN)
├── data/                                    # Persistencia local cifrada (.gitignore, privada por instalación)
│   ├── erp_database.sqlite                  # Base de datos cifrada SQLCipher 4
│   ├── vault.key.json                       # Sobres AES-256-GCM (Contraseña Maestra + Código de Emergencia)
│   └── backups/                             # Respaldos cifrados generados con VACUUM INTO
├── scripts/
│   ├── iniciar-gastroerp.ps1                # Lanzador Windows (puertos, salud /api/vault/status y logs)
│   └── detener-gastroerp.ps1                # Cierre limpio de procesos locales
├── server/
│   ├── auth/authService.ts                  # Hash scrypt de PINs, sesiones HttpOnly y cookies
│   ├── db/
│   │   ├── database.ts                      # Apertura SQLCipher en RAM, migración atómica y esquema SQLite
│   │   ├── seed.ts                          # Inicialización vacía de tablas operativas
│   │   └── seed_linked_subrecipes.ts        # Utilidad opcional de sembrado de subrecetas
│   ├── routes/
│   │   ├── api.ts                           # Orquestador principal de enrutadores /api/*
│   │   ├── httpHelpers.ts                   # Middlewares RBAC/sesión, IPs, sockets y mappers
│   │   ├── security.ts                      # Auth, sesiones JTI, usuarios, bitácora y backups
│   │   ├── pos.ts                           # Menú, Modo 86, mesas, órdenes POS y KDS
│   │   ├── inventory.ts                     # Insumos, categorías, compras, mermas, producción y toppings
│   │   └── reports.ts                       # Bootstrap consolidado, empresa y turnos de Caja Z
│   ├── scripts/
│   │   ├── migrate_to_sqlcipher.ts          # Migración CLI manual a SQLCipher
│   │   └── security_audit_smoke.ts          # Batería E2E de cifrado, RBAC, validadores y auditoría (17/17)
│   ├── security/
│   │   ├── auditLogger.ts                   # Bitácora inmutable (seguridad + eventos operativos)
│   │   ├── rateLimiter.ts                   # Bloqueo temporal progresivo anti fuerza bruta
│   │   ├── validators.ts                    # Validadores estrictos (órdenes mixtas, caja Z, lotes, mermas)
│   │   └── vaultService.ts                  # Envelope Encryption (scrypt + AES-256-GCM) y rotación de clave
│   └── index.ts                             # Servidor Express + Socket.io + rutas /api/vault/* (puerto 3080)
├── src/
│   ├── components/
│   │   ├── mobile/                          # MobileAppShell (lazy), MobilePosView, MobileKdsView
│   │   ├── pos/                             # PosCartSummaryPanel, PosProductCustomizeModal, PosMergeTablesModal
│   │   ├── production/                      # ProductionHistoryTab, ProductionWastesTab, ProductionDetailModals
│   │   ├── recipes/                         # RecipeCreateModal, RecipeEditModal, ServingOptionsSection
│   │   └── ...                              # Módulos principales, VaultUnlockScreen, PinLockScreen, SettingsModule
│   ├── context/
│   │   ├── AppContext.tsx                   # Provider unificado de estado y WebSockets
│   │   ├── appContextCore.ts                # Contrato tipado y hook retrocompatible useApp()
│   │   └── domainContexts.ts                # Hooks por dominio (POS, Inventario, Catálogo, Caja Z, Seguridad, Tema)
│   ├── data/                                # Estructuras iniciales vacías (initial*.ts, sin datos hardcodeados)
│   ├── lib/
│   │   ├── fifoEngine.ts                    # Motor puro de descuento FIFO para insumos y subrecetas
│   │   ├── ingredientHelpers.ts             # Escandallo BOM, SKU correlativo, Food Cost y Colorfigures data
│   │   ├── servingHelpers.ts                # Multiplicadores BOM y figuras dinámicas por presentación
│   │   ├── deviceMode.ts                    # Detección de modo escritorio vs. app móvil
│   │   ├── analyticsEngine.ts               # Motores BCG, ABC/ROP y análisis FIFO
│   │   ├── reportExporter.ts                # Exportación Excel (.xlsx), CSV plano y PDF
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

Al abrir `http://localhost:5180` por primera vez, define tu **Contraseña Maestra** (≥ 10 caracteres), imprime o guarda el **Código de Emergencia**, inicia sesión con **Administrador** (PIN inicial `1234`) y actualiza los PINs desde **Configuración → Seguridad & Respaldos**.

---

## 🏪 ¿Cómo pasar de Pruebas a Data Real en Producción?

Dado que el código fuente no guarda recetas ni insumos (`src/data/initial*.ts` están vacíos) y toda tu información vive cifrada dentro de `data/`, cambiar de datos de prueba a tu **data real** sin perder tu respaldo de pruebas es directo:

1. **Detén el ERP por completo:** ejecuta `Detener-GastroERP.bat` (para consolidar el archivo `-wal` y cerrar SQLCipher de forma limpia).
2. **Respalda o aparta tu carpeta de pruebas:** renombra la carpeta `data/` actual a, por ejemplo, `data_pruebas_backup/`.
3. **Inicia una bóveda limpia de producción:** ejecuta `Iniciar-GastroERP.bat` y abre `http://localhost:5180`. Al no existir `data/`, el sistema creará una base SQLCipher desde cero y te pedirá:
   - Una **nueva Contraseña Maestra** de producción.
   - Guardar en un lugar seguro el **nuevo Código de Emergencia**.
4. **Cambia credenciales y activa el control de personal:** ingresa con `Administrador` (`1234`), entra a **Configuración → Seguridad & Respaldos**, cambia de inmediato los PINs demo (`1234`, `2222`, `3333`, `4444`), crea a tu personal real y activa el bloqueo por PIN en LAN.
5. **Carga tu información real en este orden operativo:**
   1. **Empresa y Mesas:** razón social/RUC en **Configuración** y zonas/mesas reales del local.
   2. **Categorías de Insumos y Proveedores:** define tus categorías (con su *Lead Time* y vida útil promedio) y tus proveedores habituales.
   3. **Insumos y Stock Inicial:** registra materias primas y descartables (con presentaciones de compra, costos y stock mínimo), o ingrésalos mediante facturas/compras iniciales para crear los primeros lotes **FIFO**.
   4. **Subrecetas Base, Toppings y Exclusiones:** crea tus preparaciones intermedias (`SUB-xxx`), adicionales con costo y exclusiones sin inventario (ej. *Sin Azúcar*).
   5. **Carta, Recetas (BOM) y Combos:** arma tus platos/bebidas finales vinculando sus insumos, descartables y **presentaciones de servido** (Vaso, Jarra 1/2 Lt, Jarra 1 Lt, Llevar) con sus multiplicadores BOM.
6. **Genera tu primer Respaldo Cifrado y abre Caja:** antes de atender al público, crea un backup desde **Configuración → Seguridad & Respaldos** y abre el turno en **Historial de Ventas & Caja Z**.

---

## 🧪 Compilación, Lint y Auditoría de Seguridad

```bash
# 1. Linter estático en frontend y backend
npx oxlint src server

# 2. Compilar TypeScript y bundle de producción
npm run build

# 3. Smoke test de seguridad E2E sobre directorio aislado (sin tocar data/ real)
# PowerShell:
# $env:GASTRO_DATA_DIR="./tmp_smoke"; $env:SMOKE_PORT="3095"; npx tsx server/scripts/security_audit_smoke.ts
```

---

## 🌐 Operación en Red Local (LAN) vs. Internet

- **Privacidad en Git:** `.gitignore` mantiene fuera `data/`, `*.sqlite*`, `vault.key.json`, `.env*`, claves y `.apk`.
- **Red Local (On-Premise):** conecta celulares con la app Android o navegadores de mozos/barra mediante la IP LAN del servidor (`http://192.168.1.X:5180`), manteniendo las rutas críticas de bóveda (`setup`, `unlock`, `rotate-password`, `reset-admin-pin`) restringidas a `localhost`.
- **Acceso Remoto / HTTPS:** utiliza **Tailscale** o **Cloudflare Tunnel** (con TLS/HTTPS) en lugar de exponer puertos del router directamente.

---

## 📄 Licencia

Proyecto distribuido bajo licencia **MIT**.
