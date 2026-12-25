// Lets Node run the app's TypeScript modules as they're written: imports without an extension find
// their .ts file, and JSON is imported without an import attribute, as Metro allows.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function resolve(specifier, context, next) {
  if ((specifier.startsWith('.') || specifier.startsWith('/')) && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL) {
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      const url = new URL(specifier + ext, context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
  }
  // JSON imported as Metro does, without an import attribute.
  if (specifier.endsWith('.json')) {
    const r = await next(specifier, context);
    return { ...r, importAttributes: { ...r.importAttributes, type: 'json' } };
  }
  return next(specifier, context);
}
