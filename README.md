# MIMO

MIMO permite usar iMessage hablando y escuchando. Podés dictar un mensaje para alguien de confianza, escuchar el borrador y corregirlo a tu ritmo. También podés pegar un texto para que MIMO lo lea en voz alta.

[Abrir MIMO](https://mimo.xbgh9n.easypanel.host/)

## Probar en un iPhone

Abrí la web y tocá **Abrir iMessage**. Enviá el mensaje preparado. La bienvenida llega por escrito y con una nota de voz. Decí **audio** o **texto**, o enviá **1** o **2**. MIMO recuerda tu elección en ese chat. Probá decir «Quiero escribirle a mi hija» y dictar el mensaje. Después de confirmar, vos elegís el contacto en Mensajes y lo reenviás. Para cambiar tu elección, decí **cambiar formato**.

## Ejecutar en tu computadora

Después de elegir cómo recibir respuestas, MIMO pregunta si querés conectar Google. Si decís «sí», recibís un enlace y elegís los permisos en Google. Al volver al navegador donde empezaste, la conexión se activa para ese chat. Si abriste el enlace desde otro navegador, enviá la confirmación preparada en iMessage. Podés decir «no» y conectarte después desde **CONEXIONES**. MIMO puede consultar cuántos mensajes tenés sin leer, tu próximo evento y nombres de contactos.

### Configuración de Google para una instalación propia

Registrá un cliente web con el retorno HTTPS `/oauth/google/callback`. Habilitá Gmail, Calendar y People API y configurá `PUBLIC_ORIGIN`, `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en el servidor. En modo de prueba, agregá a cada tester desde Google Auth Platform. Los permisos se piden por servicio y los tokens se cifran junto al estado privado del chat. La aplicación usa `gmail.metadata`, `calendar.events.readonly` y `contacts.readonly`.

### Demo local

Necesitás Node.js 24 o posterior. La demo local y las pruebas funcionan sin credenciales.

```sh
npm ci --ignore-scripts
npm test
npm start
```

Abrí http://127.0.0.1:3000. El servidor HTTP, el flujo de iMessage y el procesamiento de audio están en `src/`. Las pruebas están en `test/`.

## Conectar una línea propia

En el servidor, configurá las variables de [.env.example](.env.example). Para mensajes reales necesitás una línea Linq, una clave API, el secreto de firma y una suscripción HTTPS a `message.received`. La ruta es `/api/linq/webhook?version=2026-02-03`. Para transcribir necesitás una clave de OpenAI y FFmpeg. Para producir las notas de voz, la imagen Docker incluye eSpeak NG en español y FFmpeg. La síntesis se ejecuta en el servidor. La base SQLite necesita un directorio persistente escribible por el proceso.

Usá una clave aleatoria de 32 bytes en hexadecimal en `PILOT_DATA_KEY` y conservala para poder abrir los borradores entre reinicios. Podés crearla localmente con `openssl rand -hex 32`. Habilitá `ENABLE_REAL_REPLIES` y `ENABLE_LIVE_OPENAI` cuando tu servidor esté listo. Las credenciales se configuran fuera de Git.

El servidor verifica la firma de Linq, separa los chats y reserva hasta 50 intentos de transcripción diarios entre todos los usuarios. Cada audio puede durar hasta dos minutos. Los turnos de ejemplo en `/api/turns` están marcados como simulados.

## Colaborar

Creá una rama desde `main`, ejecutá `npm test` y abrí un pull request que describa qué cambió para la persona usuaria. Usá datos ficticios en los ejemplos. El VPS del piloto prueba los cambios de `main` antes de desplegarlos.

## Licencia

El código de MIMO se distribuye bajo la [licencia MIT](LICENSE). Las dependencias conservan sus propias licencias.
