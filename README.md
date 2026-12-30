# Gastos mensuales

App para cargar gastos por mes, con vencimientos, pagos y totales. HTML, CSS y JavaScript, sin servidor propio.

## Cómo está armado

- **Este repositorio (público)** tiene solo el código. GitHub Pages lo publica como página web.
- **`gastos-datos` (privado)** tiene `gastos.json`, con tus gastos. La app lo lee al abrirse y lo actualiza con cada cambio.

Sin la clave de acceso, quien entre al link ve la app vacía.

## Puesta en marcha

1. En este repositorio: Settings → Pages → "Deploy from a branch", rama `main`, carpeta `/ (root)`.
2. Abrí `https://redondoramiro.github.io/gastos/` y tocá **Conectar con GitHub**. Ahí están los pasos para crear el repositorio privado y la clave.
3. Repetí la conexión en cada dispositivo. Conviene crear una clave por dispositivo: si perdés el celular, borrás solo la suya en GitHub.

## Dólares

En **Editar conceptos**, marcá `US$` en los que también se cobran en dólares. Los dólares se suman aparte y no se convierten a pesos.

## Para tener en cuenta

- La clave se guarda en el navegador del dispositivo. No la subas a este repositorio ni la uses en computadoras ajenas.
- La clave vence como máximo al año, salvo que elijas que no venza. Al vencer, la app avisa y pegás una nueva.
- Sin conexión, los cambios quedan en el dispositivo y se suben la próxima vez que la app esté abierta con internet.
- Si dos dispositivos cambian gastos distintos, se conservan los dos cambios. Si cambian el mismo, queda el último que se sincroniza.
- Cada guardado queda en el historial de `gastos-datos`, así que podés recuperar versiones anteriores.

## Archivos

- `index.html`: estructura de la página
- `styles.css`: diseño
- `db.js`: copia local en IndexedDB
- `sync.js`: lectura y guardado en GitHub
- `app.js`: pantallas, cálculos y respaldo

Al cambiar un `.js` o `.css`, subí el número de `?v=` en `index.html` para que los navegadores no usen la versión anterior.
