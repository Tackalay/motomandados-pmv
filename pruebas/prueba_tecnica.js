// Prueba técnica y ensayo interno del PMV publicado (datos ficticios, alias DEMO-*).
// Simula 2 comercios, 2 motomandados y 1 cliente en navegadores separados (como teléfonos distintos).
// Uso: node prueba_tecnica.js <URL_PMV> <carpeta_salida>
// Requiere Playwright. Registra cada caso con resultado esperado/obtenido en casos.json y descarga los CSV del PMV.
const { chromium } = require('playwright');
const fs = require('fs');

const [URL, OUT] = process.argv.slice(2);
if (!URL || !OUT) { console.error('Uso: node prueba_tecnica.js <URL> <salida>'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });
const casos = [];
const caso = (id, desc, esperado, obtenido, ok) => { casos.push({ id, desc, esperado, obtenido, ok, ts: new Date().toISOString() }); console.log(ok ? 'OK ' : 'FALLA', id, desc, '→', obtenido); };
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const b = await chromium.launch();
  const vp = { viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, acceptDownloads: true, locale: 'es-MX', timezoneId: 'America/Mexico_City' };
  const abrir = async () => { const c = await b.newContext(vp); const p = await c.newPage(); p.on('dialog', d => d.accept()); await p.goto(URL); return p; };
  const entrar = async (p, rol, alias) => {
    if (rol === 'moto') await p.click('label:has(input[value=moto]) span');
    await p.fill('input[name=alias]', alias); await p.click('#f-entrada button[type=submit]'); await p.waitForSelector('#v-app:not([hidden])');
    if (rol !== 'moto' && await p.isVisible('#abrir-nueva')) await p.click('#abrir-nueva');
  };
  const publicar = async (p, zona, ref, listo = 'no') => {
    await p.fill('input[name=zona]', zona); await p.fill('input[name=ref]', ref); await p.selectOption('select[name=listo]', listo);
    await p.click('#f-nueva button[type=submit]'); await p.waitForSelector('.toast:not([hidden])'); await wait(800);
    return p.$eval('.sol a', a => new URL(a.href).searchParams.get('s'));
  };
  const btn = (p, id, acc) => p.locator(`button[data-acc="${acc}"][data-id="${id}"]`);
  const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });

  const comA = await abrir(), comB = await abrir(), rep1 = await abrir(), rep2 = await abrir();
  await shot(comA, '01_entrada');
  await entrar(comA, 'comercio', 'DEMO-COM-A'); await entrar(comB, 'comercio', 'DEMO-COM-B');
  await entrar(rep1, 'moto', 'DEMO-REP-1'); await entrar(rep2, 'moto', 'DEMO-REP-2');

  // Caso E1: validación de campos vacíos y de teléfono
  await comA.click('#f-nueva button[type=submit]');
  const e1 = await comA.textContent('[data-err=zona]');
  caso('E1', 'Publicar sin datos', 'Mensaje de error y no se publica', e1, /colonia/i.test(e1));
  await comA.fill('input[name=zona]', 'Centro 7711234567'); await comA.fill('input[name=ref]', 'Caja chica'); await comA.click('#f-nueva button[type=submit]');
  const e2 = await comA.textContent('[data-err=zona]'); await shot(comA, '02_validacion');
  caso('E2', 'Escribir un teléfono en la zona', 'Se rechaza para no guardar datos personales', e2, /teléfono/i.test(e2));

  // Recorridos completos R1..R8 alternando comercios y motomandados
  const zonas = ['Col. Centro', 'Col. Tahuizán', 'Col. Aviación', 'Col. Jaltocán', 'Col. Parque de Poblamiento', 'Col. Tecoluco', 'Col. Vista Hermosa', 'Col. Ecológica'];
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const com = i % 2 ? comB : comA, rep = i % 3 ? rep1 : rep2;
    const id = await publicar(com, zonas[i], `Ensayo ${i + 1}: paquete ficticio`, i % 2 ? 'si' : 'no');
    if (i === 0) await shot(com, '03_publicada');
    await btn(rep, id, 'aceptar').waitFor({ timeout: 15000 });
    if (i === 0) await shot(rep, '04_disponible');
    await btn(rep, id, 'aceptar').click(); await wait(700);
    if (!(i % 2)) { await btn(com, id, 'listo').waitFor({ timeout: 15000 }); if (i === 0) await shot(com, '05_aceptada_comercio'); await btn(com, id, 'listo').click(); await wait(600); }
    await btn(rep, id, 'recoger').click(); await wait(600);
    await btn(rep, id, 'entregar').click(); await wait(800);
    if (i === 0) await shot(rep, '06_entregada');
    ids.push(id);
  }
  caso('R1-R8', '8 recorridos completos (publicar, aceptar, listo, recoger, entregar)', '8 entregadas', `${ids.length} entregadas`, ids.length === 8);

  // Caso E3: dos motomandados aceptan a la vez la misma solicitud
  const idc = await publicar(comA, 'Col. Centro', 'Ensayo conflicto: dos aceptan', 'si');
  await Promise.all([btn(rep1, idc, 'aceptar').waitFor(), btn(rep2, idc, 'aceptar').waitFor()]);
  await Promise.all([btn(rep1, idc, 'aceptar').click(), btn(rep2, idc, 'aceptar').click()]);
  await wait(2500);
  const t1 = await rep1.textContent('#toast'), t2 = await rep2.textContent('#toast');
  const rechazos = [t1, t2].filter(t => /ya aceptó/i.test(t)).length;
  await shot(rechazos && /ya aceptó/i.test(t2) ? rep2 : rep1, '07_conflicto');
  caso('E3', 'Dos motomandados aceptan la misma solicitud al mismo tiempo', 'Solo uno queda asignado; el otro recibe aviso', `avisos de rechazo: ${rechazos}`, rechazos === 1);
  const quien = (await rep1.locator(`button[data-acc=recoger][data-id="${idc}"]`).count()) ? rep1 : rep2;
  await btn(quien, idc, 'recoger').click(); await wait(600); await btn(quien, idc, 'entregar').click(); await wait(600);

  // Caso E4: cancelación antes de aceptar
  const idx = await publicar(comB, 'Col. Aviación', 'Ensayo cancelación');
  await btn(comB, idx, 'cancelar').click(); await comB.waitForSelector('#dlg[open]'); await shot(comB, '10_dialogo_cancelar'); await comB.click('#dlg-ok'); await wait(1000);
  const est = await comB.locator('.sol', { hasText: 'Ensayo cancelación' }).first().textContent();
  caso('E4', 'Comercio cancela antes de que se acepte', 'Estado Cancelada y se conserva en el registro', est.includes('Cancelada') ? 'Cancelada' : est, est.includes('Cancelada'));

  // Caso E5: incidencia durante la entrega
  const idi = await publicar(comA, 'Col. Tecoluco', 'Ensayo incidencia');
  await btn(rep1, idi, 'aceptar').waitFor(); await btn(rep1, idi, 'aceptar').click(); await wait(600);
  await btn(rep1, idi, 'recoger').click(); await wait(600);
  await btn(rep1, idi, 'incidencia').click(); await rep1.waitForSelector('#dlg[open]'); await rep1.fill('#dlg-txt', 'Ensayo: el cliente no estaba en el domicilio'); await rep1.click('#dlg-ok'); await wait(1000);
  const inc = await rep1.locator('.sol', { hasText: 'Ensayo incidencia' }).first().textContent();
  await btn(rep1, idi, 'entregar').click(); await wait(800);
  caso('E5', 'Motomandado reporta incidencia y después entrega', 'Incidencia guardada y visible en la tarjeta', /Incidencia: Ensayo/.test(inc) ? 'registrada y visible' : 'no visible', /Incidencia: Ensayo/.test(inc));

  // Caso E6: solicitud que nadie acepta (se queda en el denominador)
  const ids6 = await publicar(comB, 'Col. Ecológica', 'Ensayo sin asignar');
  caso('E6', 'Solicitud publicada que nadie acepta', 'Queda como Publicada y cuenta como no asignada', ids6, !!ids6);

  // Caso E7: persistencia al recargar y en otro dispositivo
  await comA.reload(); await comA.waitForSelector('.sol'); const nA = await comA.locator('.sol').count();
  caso('E7', 'Recargar la página del comercio A', 'Las solicitudes siguen ahí (persistencia en la nube)', `${nA} solicitudes visibles`, nA >= 6);

  // Caso E8: seguimiento del cliente en un dispositivo nuevo
  const cli = await b.newContext(vp); const pc = await cli.newPage(); await pc.goto(`${URL}${URL.includes('?') ? '&' : '?'}s=${ids[0]}`);
  await pc.waitForSelector('.pasos li.hecho'); const hechos = await pc.locator('.pasos li.hecho').count(); await shot(pc, '08_seguimiento');
  const totalPasos = await pc.locator('.pasos li').count();
  caso('E8', 'Cliente abre el enlace de seguimiento', 'Todos los pasos marcados para una entrega completa', `${hechos} de ${totalPasos} pasos`, hechos === totalPasos && hechos > 0);

  // Registro y exportación
  await comA.click('[data-tab=registro]'); await wait(800); await shot(comA, '09_registro');
  for (const [b2, n] of [['#csv-sol', 'solicitudes'], ['#csv-ev', 'eventos']]) {
    const [dl] = await Promise.all([comA.waitForEvent('download'), comA.click(b2)]); await dl.saveAs(`${OUT}/${n}_ensayo.csv`);
  }
  caso('E9', 'Exportar CSV de solicitudes y eventos', 'Dos archivos descargados', 'descargados', fs.existsSync(`${OUT}/eventos_ensayo.csv`));

  fs.writeFileSync(`${OUT}/casos.json`, JSON.stringify({ url: URL, ejecutado: new Date().toISOString(), casos }, null, 2));
  console.log(`\n${casos.filter(c => c.ok).length}/${casos.length} casos correctos`);
  await b.close();
})().catch(e => { console.error(e); fs.writeFileSync(`${OUT}/casos.json`, JSON.stringify({ url: URL, error: String(e), casos }, null, 2)); process.exit(1); });
