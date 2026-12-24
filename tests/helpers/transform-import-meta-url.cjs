/**
 * `scripts/verify-migrations.mjs` proves it is the running module with an
 * exact `import.meta.url` comparison. The CommonJS Jest runtime cannot keep
 * `import.meta`, so the URL is rewritten to the transformed module's own file
 * URL; the comparison itself stays exact.
 */
function transformImportMetaUrl({ types: t }) {
  const moduleUrl = () => t.memberExpression(
    t.callExpression(
      t.memberExpression(
        t.callExpression(t.identifier('require'), [t.stringLiteral('node:url')]),
        t.identifier('pathToFileURL'),
      ),
      [t.identifier('__filename')],
    ),
    t.identifier('href'),
  )
  return {
    name: 'metardu-transform-import-meta-url',
    visitor: {
      MemberExpression(path) {
        const { object, property, computed } = path.node
        if (computed) return
        if (!t.isMetaProperty(object)) return
        if (object.meta.name !== 'import' || object.property.name !== 'meta') return
        if (!t.isIdentifier(property, { name: 'url' })) return
        path.replaceWith(moduleUrl())
      },
    },
  }
}

module.exports = transformImportMetaUrl;
