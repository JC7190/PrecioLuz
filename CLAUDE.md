# Ahorro Luz (repositorio PrecioLuz)

App web (PWA) para iPhone: precio PVPC de hoy y mañana, y la hora más barata para cada aparato.
Se publica con GitHub Pages desde `main`: lo que se fusiona ahí llega al móvil.

- `index.html`: toda la app (estilos, pantalla y cálculos), sin librerías ni compilación.
- `sw.js`: copia para abrir sin conexión. La versión nueva se ve en la segunda apertura.

## Reglas de la app

- Los precios vienen de la API de Red Eléctrica (`apidatos.ree.es`), sin clave. Un precio que falta no es 0 €:
  se descarta, porque saldría como la hora más barata.
- Todas las fechas y horas se calculan en hora de Madrid con `madrid()`, no con la hora del móvil.
- No cambiar los nombres `lash_items` y `luz_prices` de `localStorage`: ahí están los aparatos y los precios del usuario.
- Si la app pasa a usar archivos nuevos (letras, fondos, imágenes), añádelos a la lista `APP` de `sw.js`: si no, faltan sin conexión.
- `sw.js` solo borra copias que empiezan por `luz-`, porque otras apps de jc7190.github.io comparten ese espacio.

## Cómo probar

`node pruebas/pruebas.js` abre la app en un navegador con Red Eléctrica simulada y dice qué falla. Tiene que pasar antes de publicar.
Si cambias algo que no cubren, añade su prueba en `pruebas/pruebas.js`. Con un texto detrás, solo se hacen las que lo lleven en el nombre.
Casos que ya comprueban (casi todos han fallado alguna vez):

- Paso de medianoche con la app abierta, y las 20:15, cuando se empiezan a pedir los precios de mañana.
- Sin conexión, respuesta parcial (solo hoy), precios vacíos y Red Eléctrica sin contestar.
- Tramos de 15 minutos, y días de 23 y 25 horas por el cambio de hora.
- Consumos con decimales (0,125 kWh), ordenar aparatos arrastrando y datos guardados raros.

## Versión

En cada cambio que se publique, subir a la vez `VERSION` en `index.html` (número y fecha) y `CACHE` en `sw.js`.
Cada una lleva su propia numeración.

## Dónde se trabaja

GitHub es la única casa del proyecto, siempre en la rama `main`; lo que haya en los ordenadores son copias. Javi cambia
entre móvil, torre y Mac, y se pierde si algo queda sin subir o en otra rama.

- Al empezar: trae lo último de `main`. Si la copia tiene cambios sin subir, enséñaselos antes de tocar nada.
- Al terminar, con las pruebas pasadas: únelo a `main`, súbelo y comprueba que está en GitHub.
  Javi da permiso explícito y permanente para subir a `main` desde cualquier sesión, también en la nube, aunque la sesión
  venga con su propia rama `claude/…`. No hace falta pedírselo cada vez.
- Excepción: subir a `main` publica la app. Si cambia el aspecto, súbelo antes a otra rama, enséñale capturas en claro y
  en oscuro y espera su visto bueno.
- `.githooks/pre-push` pasa las pruebas al subir a `main` y para la subida si fallan. No lo saltes con `--no-verify`.
- Si queda a medias o espera su visto bueno: súbelo a una rama y dile cuál es y qué falta.
