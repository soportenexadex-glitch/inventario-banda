@echo off
REM ============================================================
REM  Inventario Banda - Configurar este PC como CLIENTE
REM  Apunta la app instalada aqui al servidor central de la banda.
REM  Se ejecuta UNA vez al instalar. El integrante no tiene que
REM  hacer nada ni necesita ser admin: entra con su usuario y listo.
REM
REM  USO: doble clic, escribe la direccion del servidor central
REM  (la que sale en el servidor en Admin - Servidor) y pulsa Enter.
REM ============================================================
setlocal

set "DATOS=%APPDATA%\inventario-banda-app\datos"
if not exist "%DATOS%" mkdir "%DATOS%" 2>nul

echo.
echo  Direccion del servidor central
echo  (ejemplo: http://192.168.1.50:3000 )
echo  La veras en el servidor en: Admin - Servidor - Acceso desde otros PCs
echo.
set "URL="
set /p "URL=  Direccion: "
if "%URL%"=="" (
  echo  [ERROR] Tienes que escribir la direccion.
  pause
  exit /b 1
)

REM Quitar espacios y barra final
set "URL=%URL: =%"
if "%URL:~-1%"=="/" set "URL=%URL:~0,-1%"
REM Si no trae http, anadirlo (y puerto 3000 solo si no trae puerto)
echo %URL% | find "://" >nul
if errorlevel 1 (
  echo %URL% | find ":" >nul
  if errorlevel 1 (
    set "URL=http://%URL%:3000"
  ) else (
    set "URL=http://%URL%"
  )
)

echo.
echo  Comprobando %URL% ...
curl.exe -s --max-time 8 "%URL%/api/health" > "%TEMP%\anabel_health.txt" 2>nul
find "inventario-banda" "%TEMP%\anabel_health.txt" >nul 2>&1
if errorlevel 1 (
  echo  [AVISO] Ese servidor no responde ahora mismo.
  echo  Revisa la direccion y que el servidor este encendido.
  set "SN="
  set /p "SN=  Guardar de todas formas? (S/N): "
  if /i not "%SN%"=="S" (
    echo  No se ha guardado nada.
    pause
    exit /b 1
  )
) else (
  echo  [OK] Servidor accesible.
)

> "%DATOS%\cliente.json" echo {"servidor":"%URL%"}
echo.
echo  [OK] Este PC ya es cliente de %URL%.
echo  Cierra y abre la app: cargara del servidor central.
echo  Para deshacerlo, borra el archivo:
echo  %DATOS%\cliente.json
echo.
pause
