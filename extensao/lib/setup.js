// Only a user-confirmed setup action creates this installer. No remote code is fetched.
export function makeInstaller(template, host, extensionId) {
  if (!/^[a-p]{32}$/.test(extensionId)) throw new Error('ID da extensão inválido.');
  if (!template.includes('__EXTENSION_ID__') || !template.trimEnd().endsWith('::BEGIN_MT_HOST')) throw new Error('Modelo de instalador inválido.');
  return (template.trimEnd().replace('__EXTENSION_ID__', extensionId) + '\n' + host.trimEnd() + '\n').replace(/\r?\n/g, '\r\n');
}
