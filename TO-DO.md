# TO-DO — Patentes Cloud Sync + Gati SSO

## 1. Pre-requisitos antes de probar en Preview
- [ ] Agregar tu email a la whitelist de la app `patentes` en `https://admin.ezegatica.com/dashboard/apps` (ambientes `preview` y `production`).
- [ ] Verificar que `https://web.preview.ezegatica.com/patentes` haya terminado de deployar desde el branch `dev`.

## 2. Pruebas de Evaluación (Preview: `https://web.preview.ezegatica.com/patentes`)
- [ ] **Migración de patentes existentes (sin perder datos):**
  - Cargar 1–2 patentes sin iniciar sesión y verificar que estén en `localStorage['patentes']`.
  - Hacer click en **Iniciar sesión** en la píldora flotante de Gati SSO → completar login en `sso.eze.net.ar`.
  - Verificar que se creó `localStorage['patentes_pre_sync_backup']` intacto.
  - Verificar que la píldora pasa a **Sincronizado** y las patentes siguen visibles sin duplicarse.
- [ ] **Sync multi-dispositivo (Single Source of Truth):**
  - Abrir `https://web.preview.ezegatica.com/patentes` en ventana incógnito (o en el teléfono).
  - Iniciar sesión con la misma cuenta y confirmar que se descargan automáticamente las patentes.
- [ ] **Resolución de conflictos / borrados:**
  - Capturar o eliminar una patente en un dispositivo y verificar que se propaga al otro al sincronizar.
- [ ] **Modo Offline + Reintento:**
  - Activar modo offline (DevTools → Offline), capturar una patente → verificar que guarda en `localStorage` y muestra **Sin conexión**.
  - Volver a estar online → verificar que sincroniza automáticamente.
- [ ] **Logout seguro:**
  - Cerrar sesión desde el menú de la píldora → verificar que `localStorage['patentes']` **NO se borra**.
- [ ] **Verificar D1 remota (`patentes-db`):**
  ```powershell
  cd d:\Git\cloudflare-workers\patentes
  npx wrangler d1 execute patentes-db --remote --command "SELECT item_id, patente, country, date, deleted_at FROM patentes_items;"
  ```

## 3. Promoción a Producción (`https://ezegatica.com/patentes`)
- [ ] Mergear `dev` → `main` en `d:\Git\web` y pushear para deployar a `ezegatica.com/patentes`.
- [ ] (Opcional) Cuando quieras abrirlo a todo el mundo, desactivar `whitelistOnly` en la app `patentes` desde `admin.ezegatica.com/dashboard/apps`.
