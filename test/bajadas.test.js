import test from 'node:test';
import assert from 'node:assert/strict';
import { tramoClave, esKayak, salidaDeTexto } from '../api/_bajadas.js';
import { planInfo } from '../api/_lib.js';

test('tramoClave reconoce tramos por etiqueta o por nombre de plan', () => {
  assert.equal(tramoClave('San Alfonso — Melocotón'), 'san_alfonso_melocoton');
  assert.equal(tramoClave('Melocotón — San José'), 'melocoton_san_jose');
  assert.equal(tramoClave('Sección completa'), 'seccion_completa');
  assert.equal(tramoClave('Rafting Extrema $45.000'), 'san_alfonso_melocoton');
  assert.equal(tramoClave('Rafting Power $35.000'), 'melocoton_san_jose');
  assert.equal(tramoClave('Rafting Full $60.000'), 'seccion_completa');
});

test('planes vigentes: tramo y monto; los nombres antiguos se siguen reconociendo', () => {
  assert.deepEqual(planInfo('Sección completa (San Alfonso – Las Paulonias) $45.000 CLP p/p', 2), { tramo: 'Sección completa', monto: 90000 });
  assert.deepEqual(planInfo('Sección baja (Melocotón – San José) $35.000 CLP p/p', 3), { tramo: 'Melocotón — San José', monto: 105000 });
  assert.equal(tramoClave('Sección completa (San Alfonso – Las Paulonias) $45.000 CLP p/p'), 'seccion_completa');
  assert.equal(tramoClave('Sección baja (Melocotón – San José) $35.000 CLP p/p'), 'melocoton_san_jose');
  assert.deepEqual(planInfo('Sección Power (Melocotón – San José) $30.000 CLP p/p', 1), { tramo: 'Melocotón — San José', monto: 30000 });
  assert.deepEqual(planInfo('Full Sección (San Alfonso – San José) $50.000 CLP p/p', 1), { tramo: 'Sección completa', monto: 50000 });
});

test('tramoClave devuelve null para kayak, por definir y vacíos', () => {
  for (const t of ['Clases de kayak', 'Por definir', '-', '', undefined]) assert.equal(tramoClave(t), null);
});

test('esKayak solo marca las clases de kayak, no el rafting', () => {
  assert.equal(esKayak({ tramo: 'Clases de kayak', plan: 'Pack kayak $60.000' }), true);
  assert.equal(esKayak({ tramo: 'Sección completa', plan: 'Rafting Full' }), false);
  assert.equal(esKayak({ tramo: '-', plan: 'Reserva manual' }), false);
});

test('salidaDeTexto lee el formato de los QR y rechaza el resto', () => {
  const ok = { fecha: '2026-10-18', horario: '14:00' };
  for (const t of ['2026-10-18-1400', '2026-10-18 14:00', '2026-10-18T1400', ' 2026-10-18_14:00 ']) assert.deepEqual(salidaDeTexto(t), ok);
  for (const t of ['18oct-1100', '2026-10-18-1530', '2026-10-18', 'sábado grupo colegio', '', undefined]) assert.equal(salidaDeTexto(t), null);
});
