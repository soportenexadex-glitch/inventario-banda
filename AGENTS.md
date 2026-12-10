# Reglas de trabajo (acordadas con el usuario, no saltárselas nunca)

1. **NUNCA suponer, SIEMPRE verificar.** Ningún arreglo se da por bueno por
   razonamiento: hace falta prueba con evidencia (log, medida, test con
   backend temporal, o ejecución real del .exe). "Acabamos antes" verificando.
2. Tras cada implementación: sintaxis (`node --check`) + test funcional +
   subir versión + `npm run dist` + reiniciar app + verificación final.
   **Y publicar release** con `npm run publicar` (los dos instaladores + kit):
   una implementación no está terminada hasta que está subida como versión
   nueva en GitHub (el aviso de actualización vive de esos releases).
3. Antes de borrar/mover datos del usuario, comprobar contenido real.
4. Los ficheros `.bat`, `LEEME` y `dist/` (instalador + kit) se mantienen al día.
5. builds: no dejar instaladores viejos acumulados en `dist/`.
