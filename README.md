# MIMO

MIMO ayuda a preparar por iMessage un pedido para cambiar un turno. Está pensado para personas que tartamudean o prefieren dictar. Cada persona revisa su borrador, decide cómo expresarse y reenvía el mensaje a la secretaría desde su teléfono.

[Abrir MIMO](https://mimo.xbgh9n.easypanel.host/)

## Probar en un iPhone

Abrí la web y tocá **Abrir iMessage**. Enviá el mensaje preparado. MIMO te da la bienvenida en ese chat. Podés escribir **PRUEBA** para ensayar con un caso ficticio, **AJUSTES** para elegir audio o texto y **CAMBIAR** para corregir un borrador. La secretaría confirma el turno. La demo web también permite ensayar con contactos y horarios ficticios.

## Ejecutar en tu computadora

En iMessage escribí **MENÚ** para elegir un pedido, un ensayo o tus conexiones. Podés contestar con un número o por audio. **Mis conexiones → Google** permite elegir los permisos, comprobar qué cuenta vinculaste y desconectarla. La autorización abre la pantalla de Google. Para completarla, volvés al mismo chat y enviás el mensaje preparado. MIMO puede consultar cuántos mensajes tenés sin leer en Recibidos, tu próximo evento y el nombre de un contacto. Las acciones del piloto son de lectura.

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

En el servidor, configurá las variables de [.env.example](.env.example). Para mensajes reales necesitás una línea Linq, una clave API, el secreto de firma y una suscripción HTTPS a `message.received`. La ruta es `/api/linq/webhook?version=2026-02-03`. Para transcribir necesitás una clave de OpenAI y FFmpeg. La imagen Docker incluye FFmpeg. La base SQLite necesita un directorio persistente escribible por el proceso.

Usá una clave aleatoria de 32 bytes en hexadecimal en `PILOT_DATA_KEY` y conservala para poder abrir los borradores entre reinicios. Podés crearla localmente con `openssl rand -hex 32`. Habilitá `ENABLE_REAL_REPLIES` y `ENABLE_LIVE_OPENAI` cuando tu servidor esté listo. Las credenciales se configuran fuera de Git.

El servidor verifica la firma de Linq, separa los chats y reserva hasta 50 intentos de transcripción diarios entre todos los usuarios. Cada audio puede durar hasta dos minutos. Los turnos de ejemplo en `/api/turns` están marcados como simulados.

## Colaborar

Creá una rama desde `main`, ejecutá `npm test` y abrí un pull request que describa qué cambió para la persona usuaria. Usá datos ficticios en los ejemplos. El VPS del piloto prueba los cambios de `main` antes de desplegarlos.

## Licencia

El código de MIMO se distribuye bajo la [licencia MIT](LICENSE). Las dependencias conservan sus propias licencias.
