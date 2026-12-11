# Orden de entregas · Envíos Extra (Zona Norte GBA)

Aplicación web pensada para usar **con una sola mano desde el celular** por un repartidor de **Envíos Extra de Mercado Libre** en Zona Norte del Gran Buenos Aires (Don Torcuato, Pilar, Del Viso, Tortuguitas, Grand Bourg, Tigre, Pacheco, Escobar, Garín, San Miguel, Moreno, San Isidro, Vicente López, etc.).

La prioridad número uno es la **precisión**: la IA solo transcribe lo que se ve en las capturas (nunca inventa datos ni calcula distancias) y ante cualquier duda, calle repetida, altura faltante o resultado fuera de Zona Norte, la app **no adivina** y separa el pedido en **"Direcciones que no pude interpretar bien"** para que el repartidor lo chequee y lo corrija.

---

## Cómo ponerla a andar

Requisitos: **Node.js 20 o superior** (no requiere instalar dependencias con `npm install`: funciona con módulos nativos de Node).

1. Copiá el archivo de ejemplo de variables de entorno:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Completá tus claves en `.env`:
   - `GEMINI_API_KEY=...` (**obligatoria para leer capturas de pantalla con visión**). Se genera gratis en https://aistudio.google.com/apikey.
   - `GOOGLE_MAPS_API_KEY=...` (**muy recomendada** para máxima exactitud con alturas y calles del conurbano; habilitá **Geocoding API** y **Routes API** en Google Cloud).
     - *Nota:* Si dejás `GOOGLE_MAPS_API_KEY` vacía, la app funciona igual usando servicios públicos gratuitos (**Georef** del Estado argentino + verificación cruzada con **OpenStreetMap/Nominatim** + distancias de manejo real con **OSRM**). Al tener menos cobertura de alturas exactas que Google Maps, vas a ver más direcciones marcadas como dudosas por precaución.
3. Arrancá el servidor:
   ```powershell
   node server.js
   ```
4. Abrí `http://localhost:3000` en el navegador (o desde el celular conectado al mismo Wi-Fi usando la IP local de tu PC, por ejemplo `http://192.168.1.XX:3000`).
   - *Tip para el GPS del celular:* Los navegadores móviles exigen `HTTPS` (o `localhost`) para habilitar el botón de GPS. Si entrás por IP local sin HTTPS, podés escribir la dirección de salida a mano o tocar el acceso rápido **"Depósito Don Torcuato"**; si la publicás en cualquier hosting con HTTPS (Render, Railway, Fly.io, Cloudflare Tunnel, ngrok), el GPS del celular anda directo.

---

## Cómo funciona cada paso

1. **Punto de partida**: botón grande **"Usar mi ubicación actual"** (GPS del celular), buscador manual de dirección o acceso rápido al depósito de Don Torcuato.
2. **Subir capturas**: carga múltiple de imágenes (se comprimen automáticamente en el celular para subir rápido por 4G). También incluye un botón **"Cargar caso de prueba (10 direcciones reales de Zona Norte)"** para probar todo el flujo al instante.
3. **Revisión de lectura (IA con visión)**:
   - Muestra siempre el **texto literal leído de la captura** junto con calle, altura, localidad, piso/depto y observaciones editables.
   - Verifica por código que la calle y la altura extraídas realmente aparezcan en el texto transcripto (anti-invención).
4. **Geocodificación sesgada a Zona Norte y regla de direcciones dudosas**:
   - Sesga siempre las búsquedas al rectángulo de Zona Norte GBA y valida calle, altura exacta, localidad/partido y que no haya dos lugares distintos con el mismo nombre.
   - Si algo falla o es ambiguo, aparece arriba en **"Direcciones que no pude interpretar bien"** con el motivo exacto, opciones encontradas y edición manual con botón **"Corregir y volver a ubicar"**.
5. **Distancias por ruta real, agrupación y orden determinístico**:
   - Mide los kilómetros **por ruta real de manejo** desde el punto de partida (Google Routes API u OSRM), nunca en línea recta ni con IA.
   - Si dos pedidos van a la misma dirección, los junta en **una sola parada con varios paquetes**.
   - Agrupa pedidos cercanos (enlace completo configurable, por defecto **2,5 km** desde **⚙️ Ajustes**).
   - Ordena los grupos **del más lejano al más cercano** al punto de partida, y dentro de cada grupo también de lo más lejano a lo más cercano, indicando **"Empezá por acá"** al principio y **"Terminás acá"** al final.
   - Si el primer grupo supera el umbral configurable (por defecto **15 km**), muestra el aviso: *"Che, este grupo queda lejos, empezá por acá porque conviene ir primero y volver acercándote"*.
   - Cada parada tiene botón para **abrir y navegar en Google Maps** y botón para **marcar como entregada** (el progreso queda guardado en el celular aunque cierres la pestaña).

---

## Pruebas automáticas

- Tests unitarios de lógica determinística (agrupación, orden, consolidación de paquetes, anti-invención y validación de geocodificadores):
  ```powershell
  node --test test/
  ```
- Prueba integral de punta a punta con direcciones reales de Zona Norte y cálculo de rutas reales:
  ```powershell
  node scripts/prueba-10-direcciones.js
  ```
