# Guía de Despliegue Local y Acceso Remoto Seguro (Servidor Local + Cloudflare Tunnel + Dominio)

> **Estado:** Guía de arquitectura e implementación paso a paso (sin cambios aplicados en el código hasta que decidas pasar a producción).  
> **Enfoque:** Tu servidor y tu base de datos (`data/erp_database.sqlite`) permanecen **físicamente dentro de tu local**, mientras accedes desde fuera con **HTTPS automático**, **dominio propio** y **doble barrera de seguridad** usando **Cloudflare Tunnel + Cloudflare Access (Zero Trust)**.  
> **Documento complementario:** para cifrar la base de datos en disco con SQLCipher y endurecer la aplicación contra ataques OWASP ASVS, consulta [`docs/MIGRACION_BOVEDA_SQLCIPHER.md`](./MIGRACION_BOVEDA_SQLCIPHER.md).

---

## 1. Arquitectura física: ¿dónde vive el servidor?

El servidor físico debe estar **en tu propio local**, conectado al router del negocio (idealmente por cable Ethernet, no por Wi-Fi).

- **Tu base de datos nunca se sube a la nube:** `data/erp_database.sqlite` y sus respaldos permanecen en el disco local de tu equipo.
- **Continuidad operativa si cae internet:** si se va el internet en el local, el **POS**, las **mesas**, el **KDS** y el **inventario** siguen trabajando normalmente dentro de tu red Wi-Fi interna.
- **Protección eléctrica recomendada:** conecta el servidor (y el router) a un **UPS pequeño** para evitar apagones bruscos mientras SQLite escribe transacciones en disco.

### Regla crítica para SQLite (modo WAL)
`Node.js / Express` debe ejecutarse **directamente en el mismo equipo y disco local** donde se guarda `data/erp_database.sqlite`.  
**Nunca** ejecutes GastroERP en una PC leyendo el archivo `.sqlite` a través de una carpeta compartida de red (SMB/NFS), ya que el bloqueo de archivos en red puede corromper SQLite.

### Comparativa de hardware para tu servidor local

| Opción | Ventajas | Consideraciones |
| :--- | :--- | :--- |
| **Mini PC Intel N100** *(ej. Beelink / GMKtec)* | Económica (~10 W de consumo), silenciosa, corre Windows o Linux de forma nativa y puedes usar `Iniciar-GastroERP.bat` | Tiene un solo SSD: automatiza respaldos diarios hacia un USB externo o respaldo cifrado |
| **NAS con Docker** *(ej. UGREEN NASync DXP2800 / Synology serie `+`)* | Diseñado para operar 24/7, discos en espejo (**RAID 1** por si falla un disco), respaldos programados | Mayor costo inicial (equipo + 2 discos); requiere correr GastroERP + `cloudflared` dentro de Docker |
| **PC de caja actual** | Costo adicional S/ 0 | Si apagas la PC de caja al terminar el turno, se desconectan tablets, KDS y acceso remoto |

> **Nota importante sobre NAS:** si eliges un NAS, verifica que permita ejecutar **Docker / contenedores** (por ejemplo, UGREEN NASync o Synology `+`). Un disco de red básico que solo sincroniza archivos no puede ejecutar Node.js + Express + SQLite.

### Diagrama de flujo de red

```text
  Celular / Laptop desde casa (Internet)
         │
         │  HTTPS (candado verde: https://erp.tudominio.com)
         ▼
  [1] Cloudflare Access (Zero Trust)
         │  ¿Correo en lista blanca + código de 6 dígitos / Google?
         ├──► NO ──► Bloqueado en la nube (el tráfico jamás llega al local)
         │
         ▼ SÍ
  [2] Cloudflare Tunnel (conexión saliente cifrada, sin abrir puertos en el router)
         │
         ▼
  Tu Servidor en el Local (Mini PC / NAS / PC) ──► Express + Socket.io + SQLite (puerto 3080)
         ▲
         │  Wi-Fi privado del local (solo personal)
         │
  Tablets / Celulares de Mozos y Pantalla KDS en barra/cocina
```

---

## 2. ¿Por qué HTTPS + Cloudflare Tunnel + Cloudflare Access?

### Para qué sirve HTTPS en GastroERP
1. **Protege tus PINs y sesiones en tránsito:** con HTTP plano (`http://IP:puerto`), los PINs y tokens viajan en texto legible y pueden ser interceptados en la red. Con HTTPS todo viaja cifrado.
2. **Previene suplantación (*Man-in-the-Middle*):** garantiza que el dispositivo se conecta realmente a tu servidor y no a un intermediario en la red.
3. **Habilita capacidades web modernas en móviles/tablets:** cookies `Secure` + `HttpOnly`, modo pantalla completa (PWA) y funciones restringidas en HTTP plano cuando no estás en `localhost`.
4. **Indispensable para acceso externo:** obligatorio si consultas reportes, caja o inventario desde fuera del local.

### Costos reales estimados

| Componente | Costo | Qué cubre |
| :--- | :--- | :--- |
| **Cloudflare Tunnel + Access (Zero Trust)** | **\$0 / mes** | Plan gratuito hasta **50 usuarios**, certificado SSL/HTTPS automático y soporte para WebSockets (`Socket.io`) |
| **Dominio propio** *(ej. `tudominio.com`)* | **~\$10 USD / año** | Dirección fija (`erp.tudominio.com`) y gestión DNS en Cloudflare |
| **Servidor en tu local** | **\$0 / mes** en hosting | Solo consumo eléctrico doméstico (~10–15 W en Mini PC o NAS) |

### Comparativa rápida: Cloudflare Tunnel vs. Tailscale
- **Cloudflare Tunnel + Access (tu opción preferida con dominio):**
  - Entras desde **cualquier navegador común** sin instalar apps ni VPN en el celular o laptop.
  - Certificado **HTTPS** automático en `https://erp.tudominio.com`.
  - Requiere comprar un dominio (~10 USD/año); Cloudflare termina TLS en su borde para validar identidad en Access antes de reenviar por el túnel hacia tu local.
- **Tailscale (alternativa VPN):**
  - Cifrado puro punto a punto sin proxy intermedio y sin dominio obligatorio, pero requiere instalar la app de Tailscale en cada dispositivo externo (plan Personal gratis solo uso no comercial; plan comercial desde USD 8/usuario/mes).

---

## 3. Plan de implementación paso a paso (Cloudflare + Dominio)

### Paso 1: Registrar dominio y vincularlo a Cloudflare
1. Compra un dominio propio (por ejemplo `tunegocio.com`) en Cloudflare Registrar, Namecheap o Porkbun.
2. Crea una cuenta gratuita en [Cloudflare](https://dash.cloudflare.com) y agrega tu dominio.
3. Cambia los *Nameservers* de tu registrador a los que te indique Cloudflare para que administre el DNS.
4. En **SSL/TLS → Overview**, selecciona modo **Full** o **Flexible** hacia el túnel (con Cloudflare Tunnel, Cloudflare gestiona el HTTPS público del dominio automáticamente).
5. **No necesitas abrir puertos** (`Port Forwarding`) en el router de tu operador ni contratar IP pública fija (funciona incluso bajo CGNAT).

---

### Paso 2: Preparar GastroERP en modo producción (un solo puerto)
En desarrollo local usas dos puertos (`5180` Vite dev + `3080` Express). Para publicarlo detrás de Cloudflare Tunnel de forma limpia, conviene compilar el frontend y servir todo desde **un único puerto (`3080`)**:

1. **Compilar el frontend estático:**
   ```bash
   npm run build
   ```
   Esto genera la carpeta optimizada `dist/`.
2. **Servir `dist/` desde Express (`server/index.ts`) en producción:**
   Cuando decidas activar producción en un solo puerto, añade al final de `server/index.ts` (después de montar `app.use('/api', ...)` y antes de `server.listen`):
   ```ts
   import path from 'node:path';
   import { fileURLToPath } from 'node:url';

   // Servir frontend compilado (dist/) cuando exista para operar todo en el puerto 3080
   const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
   if (process.env.SERVE_STATIC === 'true') {
     app.use(express.static(distDir));
     app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
       res.sendFile(path.join(distDir, 'index.html'));
     });
   }
   ```
3. **Configurar variables de entorno en `.env` (ignorado en Git):**
   ```env
   PORT=3080
   VITE_PORT=5180
   VITE_API_PORT=3080
   SERVE_STATIC=true
   ALLOWED_ORIGINS=https://erp.tudominio.com,http://localhost:3080
   REQUIRE_AUTH=true
   ```
   - `ALLOWED_ORIGINS` ya es leído por `server/index.ts` para restringir CORS y Socket.io únicamente a tu dominio oficial y tu servidor local.
   - Si en el navegador de producción `window.location.port` no es `5180`, verifica que `src/services/apiService.ts` apunte a `/api` y origen actual cuando se accede por `https://erp.tudominio.com` (usando ruta relativa `/api` en lugar de `:3080` directo).

---

### Paso 3: Instalar `cloudflared` en el servidor de tu local

#### Opción A: Mini PC o PC con Windows
1. Abre PowerShell como Administrador e instala el conector oficial:
   ```powershell
   winget install Cloudflare.cloudflared
   ```
2. Cuando crees el túnel en el Paso 4, Cloudflare te dará un comando tipo:
   ```powershell
   cloudflared.exe service install <TOKEN_DEL_TUNEL>
   ```
   Esto lo deja registrado como **servicio de Windows** para que arranque solo cada vez que se encienda la PC.

#### Opción B: NAS con Docker (UGREEN NASync / Synology)
Crea un archivo `docker-compose.yml` con ambos servicios en la misma red local del NAS:

```yaml
services:
  gastroerp:
    image: node:24-slim
    working_dir: /app
    restart: unless-stopped
    volumes:
      - ./:/app
      - ./data:/app/data
    env_file:
      - .env
    command: npm run server
    ports:
      - "3080:3080"

  cloudflared:
    image: cloudflare/cloudflared:latest
    restart: unless-stopped
    command: tunnel --no-autoupdate run --token ${CLOUDFLARE_TUNNEL_TOKEN}
    depends_on:
      - gastroerp
```

---

### Paso 4: Crear el Túnel en Cloudflare Zero Trust
1. Entra al panel de **Cloudflare Zero Trust** (`one.dash.cloudflare.com`).
2. Ve a **Networks → Tunnels → Create a tunnel**.
3. Elige **Cloudflared**, ponle nombre (ej. `gastroerp-local`) e instala el servicio en tu PC/NAS con el token generado.
4. En **Public Hostname**, agrega la ruta:
   - **Subdomain:** `erp`
   - **Domain:** `tudominio.com`
   - **Service Type:** `HTTP`
   - **URL:** `localhost:3080` (en Docker usa `gastroerp:3080`).
5. Verifica que el estado del túnel aparezca como **HEALTHY**.

---

### Paso 5: Configurar Cloudflare Access (el "portero" antes del ERP)
Este paso es **obligatorio** para que nadie en internet pueda siquiera cargar la pantalla de login de tu ERP:

1. En **Cloudflare Zero Trust**, ve a **Access → Applications → Add an application → Self-hosted**.
2. Configura:
   - **Application name:** `GastroERP Admin & Operaciones`
   - **Session Duration:** `24 hours` (o `7 days` para tus dispositivos frecuentes).
   - **Application domain:** `erp.tudominio.com`.
3. Agrega una política (**Policy**):
   - **Policy name:** `Solo personal autorizado`
   - **Action:** `Allow`
   - **Include rule (`Emails`):** agrega explícitamente únicamente los correos autorizados (tu correo de dueño y, si corresponde, socio o contador).
4. En **Authentication → Login methods**, deja habilitado **One-time PIN** (envía un código de 6 dígitos a tu correo) y/o **Google** si usas Gmail.

---

### Paso 6: Consejos de seguridad operativa (imprescindibles)
1. **Cambia los 4 PINs iniciales de inmediato:** entra a `Configuración → Seguridad & Respaldos` y reemplaza `1234`, `2222`, `3333` y `4444` por PINs de **6 a 8 dígitos** no obvios.
2. **Mantén el bloqueo por PIN activo (`🔒 PIN Obligatorio: ACTIVO`)** antes de habilitar el dominio público.
3. **Crea un segundo usuario `admin` de respaldo** (ej. *Admin Contingencia*) con un PIN largo guardado en un gestor de contraseñas.
4. **En la PC/Mini PC de caja:**
   - Corre el día a día en una cuenta de Windows **estándar** (no Administrador de Windows) y usa contraseña en tu usuario Administrador de Windows.
   - Usa `Win + L` cuando te alejes del equipo y nunca dejes abierta la sesión `Admin` de GastroERP en la pantalla que operan los mozos/cajeros.
5. **Separa las redes Wi-Fi:** si ofreces Wi-Fi gratis a clientes, usa una red de invitados aislada (VLAN / Guest Wi-Fi) para que los clientes jamás estén en la misma subred que tus tablets POS/KDS y tu servidor.
6. **Activa el cifrado en reposo y endurecimiento de aplicación:** antes de abrir acceso remoto permanente, ejecuta la migración descrita en [`docs/MIGRACION_BOVEDA_SQLCIPHER.md`](./MIGRACION_BOVEDA_SQLCIPHER.md) (Bóveda SQLCipher en RAM + cookies `HttpOnly` + rate-limiting de PIN + bitácora de auditoría).
7. **Respaldo externo:** aunque `data/backups/` guarde copias locales, copia periódicamente tus respaldos (idealmente ya cifrados con SQLCipher) a un USB externo o nube privada.

---

## 4. Qué ocurre en la práctica cuando entras a tu dominio

| Escenario | Qué sucede |
| :--- | :--- |
| **Entras TÚ desde cualquier celular, tablet o laptop común** | 1) Al abrir `https://erp.tudominio.com`, aparece **Cloudflare Access** pidiendo tu correo/código de 6 dígitos (o Google).<br>2) Superado ese filtro, carga GastroERP con candado verde **HTTPS** y te pide tu **PIN personal**.<br>3) Operas en vivo y descargas reportes en Excel/CSV/PDF sin instalar apps ni VPN. |
| **Entra un DESCONOCIDO** | Solo ve la pantalla genérica de Cloudflare Access. Si escribe cualquier correo fuera de tu lista blanca, Cloudflare lo rechaza en la nube y la petición **nunca toca tu servidor del local**. |
| **Usas una computadora prestada o ajena** | Abre siempre el enlace en **ventana de incógnito** para que al cerrar se borren tanto la sesión de Cloudflare Access como la sesión de GastroERP. |
| **Se corta el internet en el local** | El acceso remoto mostrará túnel desconectado (`502 / 530`) hasta que vuelva la línea (luego `cloudflared` reconecta solo), pero **en el local todo sigue funcionando** en la red interna. |
| **Se va la luz** | Con UPS, el servidor aguanta microcortes; si se apaga, al volver la electricidad el servicio arranca solo (si activaste la Bóveda SQLCipher, quedará sellada hasta que ingreses tu contraseña maestra en `localhost`). |

---

## 5. Checklist antes de salir a producción remota

- [ ] Dominio propio apuntando a Cloudflare con **HTTPS** activo.
- [ ] **Cloudflare Access** configurado con lista blanca de correos (**One-time PIN** / Google) protegiendo `erp.tudominio.com`.
- [ ] Túnel `cloudflared` instalado como servicio automático (`HEALTHY`).
- [ ] GastroERP compilado (`npm run build`), sirviendo en un único puerto (`3080`) con `ALLOWED_ORIGINS` restringido a tu dominio.
- [ ] Todos los PINs por defecto cambiados en `Seguridad & Respaldos` y `PIN Obligatorio` activado.
- [ ] Red Wi-Fi operativa separada del Wi-Fi de clientes y **UPS** conectado al servidor y router.
- [ ] Plan de [`docs/MIGRACION_BOVEDA_SQLCIPHER.md`](./MIGRACION_BOVEDA_SQLCIPHER.md) evaluado/aplicado para proteger el archivo `.sqlite` y las sesiones web.
