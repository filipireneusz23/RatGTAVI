# RatGTAVI 0.4.4

Aplicación de escritorio en español para gestionar instalaciones de emuladores de compatibilidad. Distribución para Windows 10 y Windows 11 de 64 bits. Proyecto independiente, sin afiliación con Rockstar Games ni con los autores de los emuladores.

## Empezar

1. Ejecuta `RatGTAVI-Setup.exe` para instalar por usuario, o abre `RatGTAVI-Portable.exe` para usarlo sin instalación. Ambos incluyen el runtime de Electron. Los ejecutables de esta entrega carecen de firma Authenticode.
2. Completa los siete pasos del asistente. Puedes omitirlo y continuar después desde Inicio o Ajustes. RatGTAVI conserva el paso, la carpeta del juego, la carpeta de emuladores y las instalaciones importadas.
3. En **Emulador de ejecución**, usa **Importar carpeta**. Si RatGTAVI reconoce la estructura de Didgori Lite, ofrece el ejecutable directo y `Play-Lite.cmd`. Los ajustes gráficos de RatGTAVI aplican a la opción directa. El script utiliza sus propios ajustes y RatGTAVI incorpora al finalizar las últimas líneas de su registro local cuando puede localizarlo. Los emuladores sin integración verificada se pueden importar seleccionando su archivo de inicio. Los argumentos para ejecutables y la lista de archivos requeridos se pueden especificar en **Configuración avanzada**.
4. Si utilizas Didgori, consulta **Diagnóstico**. Valida la instalación, traduce los shaders, inicia hasta la primera escena y detén el proceso antes de compilar los pipelines, según las instrucciones del proyecto. La opción de instalar NVIDIA Streamline es voluntaria y descarga únicamente el paquete oficial de NVIDIA con confirmación y verificación SHA-256.
5. Pulsa **INICIAR JUEGO**. **Consola** permite seguir, buscar, filtrar, copiar y exportar la salida. Los registros de consola corresponden a la sesión actual. El historial, los códigos de salida y los últimos 2.000 registros se guardan entre sesiones. Las rutas privadas conocidas se ocultan en las copias persistentes de los registros.

## Primer inicio y datos locales

- La presentación dura unos tres segundos como mínimo y muestra las fases reales de carga de ajustes, hardware y emulador. Puedes desactivarla en **Ajustes**. Funciona sin conexión.
- Si actualizas desde VI Launcher 0.1, RatGTAVI abre la carpeta de datos anterior bajo `%APPDATA%`. Conserva las rutas, emuladores, preferencias, historial y componentes. Los perfiles anteriores que superen las comprobaciones conservan su tutorial completado. Si la marca antigua contradice el estado real de la configuración, se abre el tutorial con las rutas guardadas. Una instalación nueva usa la carpeta `RatGTAVI`.
- El instalador conserva el directorio de instalación registrado por la edición anterior y crea accesos directos de RatGTAVI. El desinstalador elimina los archivos distribuidos y los accesos directos de RatGTAVI. Los datos del usuario se mantienen. En el paso final del instalador puedes abrir RatGTAVI. Los instaladores nuevos publicados por GitHub usan el NSIS estándar de Electron Builder; una instalación local anterior puede seguir figurando como entrada independiente de Windows, aunque el perfil de RatGTAVI sea compartido.
- Para cambiar decisiones del asistente, usa **Volver a ejecutar el asistente de configuración** desde Ajustes. El asistente carga las rutas guardadas.

La limpieza de shaders envía a la papelera la caché gestionada del emulador después de mostrar la carpeta y pedir confirmación. Al quitar una instalación importada se elimina su entrada del launcher.

Los informes y registros exportados ocultan rutas conocidas, correos y algunos patrones de credenciales. Revisa el archivo antes de compartirlo si el emulador imprime información privada.

## Emuladores e investigación

| Entrada | Estado en esta versión |
| --- | --- |
| [VIctory](https://github.com/Marvisak/VIctory) | Identificado en la documentación de Didgori. GitHub devolvió acceso bloqueado. Importación manual. |
| [VIctory NVIDIA](https://github.com/trustno1-coder/VIctory-NVIDIA) | Identificado como base de Didgori. GitHub devolvió acceso bloqueado. Importación manual. |
| VIctory Lite | Nombre utilizado por el fork público de Didgori en su documentación. Usa el adaptador Didgori para ese flujo. La entrada independiente admite importación manual. |
| [Didgori](https://github.com/inshalazeem/didgori) | Adaptador integrado para el fork documentado. La rama se comprobó en la revisión [d8d8328](https://github.com/inshalazeem/didgori/tree/d8d83288cf584ac19a5bfb3c201bb5a434aa39a1). |
| Didgori Lite | Variante independiente sin verificar. Importación manual. |

El adaptador Didgori prepara el entorno a partir de [Play-Lite.cmd](https://github.com/inshalazeem/didgori/blob/d8d83288cf584ac19a5bfb3c201bb5a434aa39a1/Play-Lite.cmd) y [Setup-Lite.cmd](https://github.com/inshalazeem/didgori/blob/d8d83288cf584ac19a5bfb3c201bb5a434aa39a1/Setup-Lite.cmd), con ejecución directa del binario y una ruta de caché dedicada. Consulta los requisitos de instalación del proyecto antes de importar una compilación. El perfil Lite usa Series S y los parámetros de memoria del fork. Ofrece 720p con DLSS Calidad si están presentes los componentes documentados de Streamline y la ruta de 1080p sin DLSS.

El 4 de diciembre de 2026, el [repositorio público de Didgori](https://github.com/inshalazeem/didgori/releases) tenía cero publicaciones y el [enlace de descarga de su documentación](https://github.com/didgori-1121/VIctory-Lite/releases) devolvía 404. Las cinco entradas admiten **Importar emulador existente**. El adaptador de Didgori puede mostrar **Instalar** cuando encuentra una publicación estable de Windows en el repositorio verificado con un ZIP y SHA-256 publicados. Comprueba el espacio, el tamaño, el hash, las rutas del ZIP y el ejecutable x64 antes de registrar la instalación.

Desde **Ajustes** puedes elegir dónde guardar nuevas instalaciones. Cada instalación gestionada tiene su propia carpeta y un identificador que RatGTAVI exige antes de enviarla a la papelera. Las instalaciones antiguas sin identificador se conservan como externas, con sus rutas y configuración. **Quitar de RatGTAVI** elimina únicamente su registro. **Buscar actualizaciones de emuladores** consulta las publicaciones por separado de las actualizaciones de la aplicación. La carpeta anterior permanece disponible hasta que queda registrada la versión nueva.

[Rockstar enumera PlayStation 5 y Xbox Series X|S](https://support.rockstargames.com/articles/4QfG4FmZCf5W1gS8jy4UVT/plataformas-ediciones-y-versiones-de-grand-theft-auto-vi). La compatibilidad real y el rendimiento de estos emuladores son experimentales. El launcher se distribuye sin archivos de juego, claves, cracks ni mecanismos de elusión.

## Alcance y verificación

- Pendientes: perfiles adicionales documentados, actualización automática de emuladores distintos de Didgori, detección de VRAM libre en tiempo real y comprobaciones específicas de Visual C++, DirectX y Vulkan. La VRAM que se muestra, cuando está disponible, es la capacidad que declara el sistema.
- Las pruebas incluidas cubren rutas con caracteres especiales, argumentos literales, contención de enlaces y preparación del flujo Didgori. En Electron bajo Linux se comprobó el perfil limpio, la migración, la importación de Play-Lite.cmd, las dependencias opcionales, los avisos, el bloqueo cuando el emulador se mueve y el restablecimiento sin borrar archivos. La ejecución del script, del instalador y del juego en Windows requiere prueba en ese sistema. La compilación de Windows se genera desde Linux. La instalación y la ejecución del juego requieren una prueba en Windows.
- Cambiar o importar un archivo de emulador puede cambiar lo que ejecuta. Usa el binario del autor que hayas verificado.

## Desarrollo

Con Node.js 24 y Git instalados en el equipo de desarrollo, ejecuta:

```sh
npm ci
npm test
npm run dev
```

Vite sirve la interfaz en `127.0.0.1:5173` y Electron la abre con recarga al editar archivos del renderer. Reinicia el comando al editar el proceso principal. La versión de desarrollo mantiene el renderer separado del proceso principal y deshabilita las actualizaciones. Para verificar la compilación local empaquetada puedes usar `npm run build` y `npm start`.

## Vincular el repositorio y publicar

1. Crea o elige **tu repositorio público de GitHub** para RatGTAVI y sube a él el contenido de este proyecto, incluida la carpeta oculta `.github`. La distribución de actualizaciones usa GitHub Releases público para que los usuarios puedan acceder sin credenciales. Mantén fuera del repositorio `node_modules/`, `dist/`, `release/`, archivos del juego, emuladores ajenos, perfiles de AppData y certificados.
2. En la configuración del repositorio verifica que GitHub Actions esté habilitado y que la organización permita al job de publicación usar `contents: write`. El workflow usa el token temporal de Actions exclusivamente en ese job. Toma el propietario y el repositorio de `GITHUB_REPOSITORY`; no hay que editar una URL en el código.
3. Para publicar esta versión, comprueba que `package.json` y `package-lock.json` indican **0.4.4** y que `CHANGELOG.md` incluye la sección `## 0.4.4`. Después de subir el commit con el workflow, crea la etiqueta y envíala:

   ```sh
   git tag v0.4.4
   git push origin v0.4.4
   ```

4. Abre **Actions → Publicar RatGTAVI** y espera a que ambos jobs terminen. El primero instala dependencias, ejecuta las pruebas y genera en Windows el instalador NSIS, la edición portable, `latest.yml` y el blockmap del instalador. Comprueba el tamaño y SHA-512 del instalador antes de pasarlo al segundo job. El segundo crea un borrador, sube todos los archivos y hace pública la release solo al final. No publiques los metadatos de un build diferente junto con el ejecutable.
5. Descarga una vez `RatGTAVI-Setup-0.4.4.exe` de esa release e instálalo en Windows. Reparte a los usuarios el enlace a ese instalador. Las versiones 0.3.0 y anteriores, la edición portable y las compilaciones de prueba sin repositorio carecen del origen de actualizaciones integrado.
6. Desde la instalación 0.4.3, comprueba **Ajustes → Actualizaciones → Buscar actualizaciones**, descarga y confirma **Actualizar y reiniciar**. Para una versión posterior, actualiza ambos archivos de versión y el changelog antes de etiquetar siguiendo SemVer.

Las búsquedas automáticas se hacen al iniciar y cada cuatro horas. La descarga automática se activa aparte en Ajustes. La instalación siempre pide confirmación y espera a que se cierre el emulador y acaben las operaciones activas. La edición portable se actualiza abriendo el nuevo ejecutable publicado. Sus datos siguen en el mismo perfil local.

### Firmas y compilación local

Si tienes un certificado Authenticode, configura los secretos de Actions `WINDOWS_CSC_LINK` y `WINDOWS_CSC_KEY_PASSWORD`. Electron Builder firmará los ejecutables y el actualizador verificará el editor de los paquetes firmados cuando esté configurado. Las publicaciones sin certificado usan el SHA-512 de GitHub Releases para comprobar integridad y conservan los avisos estándar de Windows.

Para compilar un instalador de prueba sin vincular un repositorio, instala NSIS 3 e incluye `makensis` en `PATH` o usa `MAKENSIS`. Ejecuta `npm run dist:win`. Este instalador local usa el mecanismo NSIS anterior y sirve para ver la interfaz y el estado de actualizaciones, que aparecerá como sin repositorio. Usa el instalador generado por Actions para la distribución con actualizaciones automáticas.
