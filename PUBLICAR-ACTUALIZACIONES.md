# Publicar una actualización (para el técnico, 1 vez por versión)

Los usuarios reciben el aviso solos en la app; aquí se explica cómo
colgar la versión nueva en GitHub para que les llegue.

## Requisitos (solo la primera vez)

1. Crear un repositorio **público** en GitHub (ej. `inventario-banda`).
   Tiene que ser público: la app descarga el instalador sin claves.
   Los datos de la banda NO están en el repo, solo el programa.
2. En este PC: `gh auth login` (una vez) o subir el instalador a mano
   desde la web de GitHub (Releases -> Draft new release).
3. Poner el repo en `package.json` -> `updateRepo`:
   `{ "owner": "TU-USUARIO", "repo": "inventario-banda" }`.
   Sin esto, la app no comprueba nada.

## Publicar versión nueva

1. Subir versión en `package.json`, `npm run dist` (genera los dos Setup:
   servidor y cliente).
2. `npm run publicar` (usa `gh`; con `-- --dry-run` para ensayar).
   Crea el release `vX.Y.Z` y sube el instalador + scripts + LEEME.
3. Comprobar en GitHub que el release existe con sus archivos.

## Cómo llega al usuario

- Al abrir la app comprueba el último release (y cada 6 h).
- Si hay versión mayor, la descarga en segundo plano.
- Abajo a la derecha sale "Reiniciar y actualizar": al pulsar se
  instala en silencio (sin asistente) y la app se cierra.
- Al salir con actualización pendiente también se instala.
- Servidor sin ventana: se instala al salir; si tiene arranque
  automático, el siguiente encendido ya va actualizado.

## Notas

- No hay versiones parciales: siempre instaladores completos (~160 MB cada uno).
- Si GitHub no responde, la app sigue funcionando igual (avisa en log).
- Comprobación manual: Admin -> Servidor -> Actualizaciones.
