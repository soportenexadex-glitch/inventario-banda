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
- Si hay versión mayor, abajo a la izquierda sale fijo: "Nueva
  actualización disponible, pulse aquí para reiniciar e instalar
  la update", con el botón "Actualizar ahora". Nada se descarga
  ni se instala solo: al pulsar descarga, reinicia e instala en
  silencio (sin asistente) y la app se cierra.

## Notas

- No hay versiones parciales: siempre instaladores completos (~160 MB cada uno).
- Si GitHub no responde, la app sigue funcionando igual (avisa en log).
- Comprobación manual: Admin -> Servidor -> Actualizaciones.
