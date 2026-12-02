const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidEmail, isValidPhone, isValidAddress, isValidHttpsImage, isValidPersonName } = require('../validators');

test('valida datos de contacto y nombres', () => {
  assert.equal(isValidEmail('cliente@ejemplo.com'), true);
  assert.equal(isValidEmail('correo-invalido'), false);
  assert.equal(isValidPhone('300 123 4567'), true);
  assert.equal(isValidPhone('teléfono123'), false);
  assert.equal(isValidAddress('Calle 10 # 20-30'), true);
  assert.equal(isValidAddress('abc\n123'), false);
  assert.equal(isValidPersonName('Juan Pérez'), true);
  assert.equal(isValidPersonName('x'), false);
});

test('solo acepta URL HTTPS seguras para imágenes', () => {
  assert.equal(isValidHttpsImage('https://example.com/imagen.webp'), true);
  assert.equal(isValidHttpsImage('http://example.com/imagen.webp'), false);
  assert.equal(isValidHttpsImage('javascript:alert(1)'), false);
  assert.equal(isValidHttpsImage('https://usuario:clave@example.com/img.png'), false);
  assert.equal(isValidHttpsImage(''), true);
});
