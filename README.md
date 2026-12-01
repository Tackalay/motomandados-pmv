# Motomandados Huejutla · PMV v1.0

PMV de una sola función para coordinar entregas entre pequeños comercios y motomandados de Huejutla de Reyes, Hidalgo.
Proyecto de fin de mes 3 de Integradora (UTHH), Grupo A, Bina 04: Diana Laura Hernández Martínez y Brayan Lara Barrios.

## Recorrido central
1. El comercio entra con un alias, publica una solicitud (zona, referencia, tarifa) y puede marcar "Pedido listo".
2. Los motomandados ven las solicitudes en tiempo real; el primero que acepta queda asignado (transacción: no hay dobles asignaciones).
3. El motomandado marca Recogido y Entregado. El cliente consulta el enlace de seguimiento `?s=<id>`.
4. La pestaña Registro muestra los eventos con hora y exporta `solicitudes.csv` y `eventos.csv`.

## Ruta de demostración
Abrir la URL publicada en dos ventanas o teléfonos. En una, entrar como comercio con `DEMO-COM` y publicar. En la otra, entrar como motomandado con `DEMO-REP` y aceptar. Marcar listo, recogido y entregado; abrir el enlace de seguimiento y la pestaña Registro. Los alias que empiezan con DEMO se marcan como datos de demostración.

## Configuración y ejecución
- Sin dependencias ni compilación: HTML, CSS y JavaScript (módulos ES).
- Datos: Cloud Firestore (Firebase, plan Spark). Copiar `config.example.js` como `config.js` y pegar la configuración web del proyecto. Publicar `firestore.rules` en la consola de Firebase.
- Sin `config.js` con credenciales, la app funciona en **modo local** (localStorage) solo para ensayos.
- Local: `python3 -m http.server 8000` en esta carpeta y abrir http://localhost:8000.
- Publicación: GitHub Pages desde la rama `main`, carpeta raíz.

## Prueba técnica
`pruebas/prueba_tecnica.js` (Playwright): `node pruebas/prueba_tecnica.js <URL> <carpeta_salida>`. Registra casos esperados y obtenidos en `casos.json` y descarga los CSV.

## Límites y operación manual
Sin cuentas ni contraseñas (alias); sin pagos, GPS ni notificaciones. La bina verifica a los participantes en persona, comparte el domicilio exacto por mensaje privado solo con el motomandado asignado y levanta la bitácora diaria de necesidades de entrega.

La configuración web de Firebase no es un secreto; la protección de los datos está en las reglas de Firestore.
