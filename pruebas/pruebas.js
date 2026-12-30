/* Pruebas de Ahorro Luz.   node pruebas/pruebas.js            todas
                            node pruebas/pruebas.js "sin conexión"   solo esas
   Los precios son inventados. No se conecta a Red Eléctrica. */
'use strict';
const fs = require('fs'), path = require('path');
const { prueba, ejecutar, sinDesbordar, assert } = require('./base');
const RAIZ = path.join(__dirname, '..'), HORA = 3600e3;

// ---------- Datos simulados ----------
const FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' });
/** Instante en que en Madrid son esa fecha y hora, con horario de verano o de invierno. */
function madrid(fecha, hm = '00:00') {
  for (const d of [1, 2]) { const t = Date.parse(`${fecha}T${hm}:00Z`) - d * HORA; if (FMT.format(t) === `${fecha} ${hm}`) return t; }
  throw new Error('esa hora no existe en Madrid');
}
const sumar = (fecha, n) => new Date(Date.parse(fecha + 'T12:00:00Z') + n * 24 * HORA).toISOString().slice(0, 10);
/** Un día de precios en €/MWh, como los manda Red Eléctrica. precio recibe el número de tramo. */
function dia(fecha, precio, paso = HORA) {
  const v = [];
  for (let t = madrid(fecha), i = 0; t < madrid(sumar(fecha, 1)); t += paso, i++) v.push({ value: precio(i), datetime: new Date(t).toISOString() });
  return v;
}
const HOY = '2026-01-15', MAN = '2026-01-16';
const curva = i => 100 + 10 * Math.abs(i - 4);              // la más barata, de 04:00 a 05:00; la más cara, a las 23:00
const respuesta = (...dias) => ({ included: [{ attributes: { title: 'PVPC (€/MWh)', values: dias.flat() } }] });

/** Abre la app a una hora con Red Eléctrica simulada. ree recibe la dirección y devuelve datos, un número de error o 'colgada'. */
async function abrir({ page, ctx, url }, { hora = madrid(HOY, '10:30'), ree, guardado } = {}) {
  const pedidas = [];
  await ctx.route(/apidatos\.ree\.es/, async r => {
    pedidas.push(r.request().url());
    const x = ree(r.request().url());
    if (x === 'colgada') return;
    if (x === 'red') return r.abort('internetdisconnected');
    if (typeof x === 'number') return r.fulfill({ status: x, json: { errors: [{ detail: 'fallo simulado' }] }, headers: { 'Access-Control-Allow-Origin': '*' } });
    return r.fulfill({ json: x, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.clock.install({ time: hora });
  if (guardado) await page.addInitScript(g => { for (const k in g) if (localStorage.getItem(k) === null) localStorage.setItem(k, g[k]); }, guardado);
  await page.goto(url);
  return pedidas;
}
const texto = (page, id) => page.locator('#' + id).innerText();
const listo = page => page.waitForFunction(() => document.getElementById('status').hidden);
const barras = page => page.locator('#chart .hit').count();
const enMs = (fecha, precio, paso = HORA) => dia(fecha, precio, paso).map(v => [Date.parse(v.datetime), Date.parse(v.datetime) + paso, v.value / 1000]);

// ---------- Precios ----------
prueba('precio de ahora, hora más barata y hora más cara', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)) }); await listo(p.page);
  assert.strictEqual(await texto(p.page, 'nowPrice'), '0,160');
  assert.strictEqual(await texto(p.page, 'loTime'), '04:00–05:00');
  assert.strictEqual(await texto(p.page, 'hiTime'), '23:00–00:00');
  assert.strictEqual(await barras(p.page), 24);
});
prueba('un precio vacío no cuenta como 0 € ni sale como el más barato', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, i => i === 12 ? null : curva(i))) }); await listo(p.page);
  assert.strictEqual(await texto(p.page, 'loTime'), '04:00–05:00');
  assert.strictEqual(await barras(p.page), 23);
});
prueba('tramos de 15 minutos', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, i => i === 50 ? 10 : 100, HORA / 4)) }); await listo(p.page);
  assert.strictEqual(await barras(p.page), 96);
  assert.strictEqual(await texto(p.page, 'loTime'), '12:30–12:45');
});
for (const [fecha, horas] of [['2026-03-29', 23], ['2026-10-25', 25]]) prueba(`día de ${horas} horas por el cambio de hora`, async p => {
  const pedidas = await abrir(p, { hora: madrid(fecha, '10:30'), ree: () => respuesta(dia(fecha, curva)) }); await listo(p.page);
  assert.strictEqual(await barras(p.page), horas);
  // El día se da por completo: no se vuelve a pedir a la media hora
  await p.page.clock.fastForward(31 * 60e3);
  assert.strictEqual(pedidas.length, 1);
});
prueba('la hora es la de Madrid aunque el móvil esté en otro país', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)) }); await listo(p.page);
  assert.strictEqual(await texto(p.page, 'nowPrice'), '0,160');
  assert.strictEqual(await texto(p.page, 'loTime'), '04:00–05:00');
}, { timezoneId: 'America/Mexico_City' });

// ---------- Con la app abierta ----------
prueba('al pasar la medianoche enseña el día nuevo', async p => {
  await abrir(p, { hora: madrid(HOY, '23:58'), ree: () => respuesta(dia(HOY, curva), dia(MAN, i => 200 + i)) }); await listo(p.page);
  assert.strictEqual(await texto(p.page, 'todayDate'), '15/01/26');
  await p.page.clock.runFor(3 * 60e3);
  assert.strictEqual(await texto(p.page, 'todayDate'), '16/01/26');
  assert.strictEqual(await texto(p.page, 'nowPrice'), '0,200');
  assert.strictEqual(await barras(p.page), 24);
});
prueba('los precios de mañana se piden solos a partir de las 20:15', async p => {
  let publicado = false;
  const pedidas = await abrir(p, { hora: madrid(HOY, '20:05'), ree: () => publicado ? respuesta(dia(HOY, curva), dia(MAN, curva)) : respuesta(dia(HOY, curva)) }); await listo(p.page);
  assert.ok(await p.page.locator('#daytabs').isHidden());
  await p.page.clock.runFor(9 * 60e3);
  assert.strictEqual(pedidas.length, 1, 'antes de las 20:15 no hay que pedir nada');
  publicado = true;
  await p.page.clock.runFor(65e3);   // hasta las 20:15 y pocos segundos: si se adelanta más, salta el límite de 15 s de la petición
  await p.page.locator('#tabTomorrow').click();
  assert.strictEqual(await texto(p.page, 'chartDate'), '16/01/26');
});

// ---------- Fallos de conexión ----------
prueba('sin conexión y sin nada guardado: avisa y reintenta al minuto', async p => {
  let red = false;
  await abrir(p, { ree: () => red ? respuesta(dia(HOY, curva)) : 'red' });
  await p.page.locator('#status.err').waitFor();
  assert.match(await texto(p.page, 'status'), /No se pudieron cargar los precios \(sin conexión\)/);
  assert.ok(await p.page.locator('#now').isHidden(), 'no debe enseñar un precio inventado');
  red = true;
  await p.page.clock.runFor(61e3); await listo(p.page);
  assert.strictEqual(await texto(p.page, 'nowPrice'), '0,160');
});
prueba('sin conexión pero con los precios de hoy guardados: los enseña', async p => {
  await abrir(p, { ree: () => 'red', guardado: { luz_prices: JSON.stringify(enMs(HOY, curva)) } });
  await listo(p.page);
  assert.strictEqual(await texto(p.page, 'nowPrice'), '0,160');
});
prueba('los precios guardados de ayer no se enseñan como si fueran de hoy', async p => {
  await abrir(p, { ree: () => 'red', guardado: { luz_prices: JSON.stringify(enMs('2026-01-14', curva)) } });
  await p.page.locator('#status.err').waitFor();
  assert.ok(await p.page.locator('#now').isHidden());
  assert.ok(await p.page.locator('#chartbox').isHidden());
});
prueba('si Red Eléctrica falla al pedir los dos días, pide solo hoy', async p => {
  await abrir(p, { ree: u => u.includes(MAN) ? 502 : respuesta(dia(HOY, curva)) }); await listo(p.page);
  assert.strictEqual(await barras(p.page), 24);
});
prueba('si Red Eléctrica no contesta, avisa en vez de quedarse cargando', async p => {
  const pedidas = await abrir(p, { ree: () => 'colgada' });
  for (let i = 1; i <= 2; i++) { while (pedidas.length < i) await new Promise(ok => setTimeout(ok, 20)); await p.page.clock.runFor(16e3); }
  await p.page.locator('#status.err').waitFor();
  assert.match(await texto(p.page, 'status'), /Red Eléctrica no contesta/);
});

// ---------- Aparatos ----------
prueba('recomienda la hora más barata que queda y calcula el coste', async p => {
  await abrir(p, { hora: madrid(HOY, '10:30'), ree: () => respuesta(dia(HOY, i => i === 15 || i === 16 ? 50 : 200)), guardado: { lash_items: JSON.stringify([{ name: 'Lavadora', kwh: 2, min: 120 }]) } }); await listo(p.page);
  const t = await p.page.locator('.item').innerText();
  assert.match(t, /15:00/); assert.match(t, /Hoy · Acaba 17:00/);
  assert.match(t, /Coste 0,10 €/); assert.match(t, /Ahorras 0,30 €/); assert.match(t, /4h30/);
});
prueba('añadir con decimales, rechazar lo que no es un número y editar sin perder decimales', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)), guardado: { lash_items: '[]' } }); await listo(p.page);
  const { page } = p;
  await page.locator('#openAdd').click();
  for (const malo of ['1,5abc', '-2', '0', '51', '']) {
    await page.fill('#fName', 'Cargador'); await page.fill('#fKwh', malo); await page.locator('#fSave').click();
    assert.ok(await page.locator('#formErr').isVisible(), `«${malo}» no debería valer`);
  }
  await page.fill('#fKwh', '0,125'); await page.locator('#fSave').click();
  assert.match(await page.locator('.item').innerText(), /0,125\s*kWh/);
  await page.locator('.edit').click();
  assert.strictEqual(await page.inputValue('#fKwh'), '0,125');
});
prueba('un nombre con código se enseña como texto y no se ejecuta', async p => {
  const malo = '<img src=x onerror="window.roto=1">';
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)), guardado: { lash_items: JSON.stringify([{ name: malo, kwh: 1, min: 60 }]) } }); await listo(p.page);
  assert.strictEqual(await p.page.locator('.item-name').innerText(), malo);
  assert.strictEqual(await p.page.evaluate(() => window.roto), undefined);
});
for (const [que, valor] of [['rotos', '{no es json'], ['de otro tipo', '{"a":1}'], ['raros', '[null,{"name":"X"},{"name":"Bueno","kwh":"2","min":"60"},{"name":"Y","kwh":-1,"min":60}]']])
  prueba(`datos guardados ${que}: la app abre igual`, async p => {
    await abrir(p, { ree: () => respuesta(dia(HOY, curva)), guardado: { lash_items: valor, luz_prices: valor } }); await listo(p.page);
    assert.strictEqual(await p.page.locator('.item').count(), que === 'raros' ? 1 : 3);
  });
prueba('ordenar arrastrando se guarda', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)) }); await listo(p.page);
  const { page } = p, g = page.locator('.grip').first();
  await g.scrollIntoViewIfNeeded();
  const a = await g.boundingBox(), alto = (await page.locator('.item').nth(1).boundingBox()).height;
  await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down();
  await page.mouse.move(a.x + 20, a.y + 20 + alto * .4, { steps: 4 }); await page.mouse.move(a.x + 20, a.y + 20 + alto, { steps: 6 });
  await page.mouse.up();
  const orden = ['Lavadora', 'Lavavajillas', 'Termo'];
  assert.deepStrictEqual(await page.locator('.item-name').allInnerTexts(), orden);
  assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('lash_items')).map(x => x.name)), orden);
});
prueba('quitar pide un segundo toque', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)) }); await listo(p.page);
  const b = p.page.locator('.remove').first();
  await b.click(); assert.strictEqual(await p.page.locator('.item').count(), 3);
  await b.click(); assert.strictEqual(await p.page.locator('.item').count(), 2);
});

// ---------- App ----------
prueba('no se sale de la pantalla en ningún móvil', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva), dia(MAN, curva)), guardado: { lash_items: JSON.stringify([{ name: 'Lavavajillas de la cocina de abajo del todo', kwh: 12.125, min: 210 }]) } }); await listo(p.page);
  await sinDesbordar(p.page, 'Principal');
  await p.page.locator('#openAdd').click(); await sinDesbordar(p.page, 'Formulario');
});
prueba('los números de la gráfica se leen (12 px o más) en cualquier ancho, también al girar', async p => {
  await abrir(p, { ree: () => respuesta(dia(HOY, curva)) }); await listo(p.page);
  for (const width of [320, 390, 844, 1280]) {
    await p.page.setViewportSize({ width, height: 700 });
    await p.page.waitForFunction(() => { const s = document.querySelector('#chart svg'); return Math.abs(s.viewBox.baseVal.width - s.clientWidth) < 2; });
    assert.ok(await p.page.evaluate(() => { const s = document.querySelector('#chart svg'); return parseFloat(getComputedStyle(s).fontSize) * s.clientWidth / s.viewBox.baseVal.width; }) >= 11.9, `a ${width} px`);
  }
});
prueba('se abre sin conexión con la copia guardada', async ({ page, srv, url }) => {
  await page.goto(url);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; while (!navigator.serviceWorker.controller) await new Promise(r => setTimeout(r, 50)); });
  srv.caido = true;
  await page.reload();
  assert.strictEqual(await page.locator('h1').innerText(), 'Ahorro Luz');
}, { serviceWorkers: 'allow' });
prueba('la copia sin conexión solo cita archivos que existen y no borra las de otras apps', async () => {
  const sw = fs.readFileSync(path.join(RAIZ, 'sw.js'), 'utf8');
  for (const f of JSON.parse(sw.match(/const APP = (\[[^\]]*\])/)[1])) assert.ok(fs.existsSync(path.join(RAIZ, f)), `falta ${f}`);
  const app = JSON.parse(sw.match(/const APP = (\[[^\]]*\])/)[1]);
  for (const [, f] of fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8').matchAll(/url\((estilo\/[^)]+)\)/g)) assert.ok(app.includes(f), `${f} no está en la copia sin conexión`);
  assert.match(sw, /startsWith\("luz-"\)/);
});

ejecutar({ raiz: RAIZ });
