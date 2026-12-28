// Lint settings. Run with: npm run lint
import js from '@eslint/js'
import globals from 'globals'

// bundle.mjs removes comments and then finds imports and exports by line. These rules keep true what it assumes
// about one module. What only the build can see, it refuses by name: a missing export, an import cycle, and two
// files whose names differ only in punctuation.
const inFunction = node => {
  for (let n = node.parent; n; n = n.parent) if (/Function/.test(n.type)) return true
  return false
}
const bundler = {
  rules: {
    'comment-lines': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          own:
            'A comment of more than one line needs its lines to itself. The bundler removes only such a comment, ' +
            'and would read an import or export line inside any other as code.',
        },
      },
      create(context) {
        const code = context.sourceCode
        return {
          Program() {
            for (const c of code.getAllComments()) {
              if (c.type !== 'Block' || c.loc.start.line === c.loc.end.line) continue
              const before = code.lines[c.loc.start.line - 1].slice(0, c.loc.start.column)
              const after = code.lines[c.loc.end.line - 1].slice(c.loc.end.column)
              if (before.trim() || after.trim()) context.report({ loc: c.loc, messageId: 'own' })
            }
          },
        }
      },
    },
    'module-shape': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          first:
            'Put every import above the other code. The bundler leaves an import where it stands, ' +
            'so code above it would run before the name exists.',
          wait: 'No await outside a function. The bundler wraps each module in a plain function.',
        },
      },
      create(context) {
        return {
          Program(node) {
            let other = false
            for (const part of node.body) {
              if (part.type !== 'ImportDeclaration') other = true
              else if (other) context.report({ node: part, messageId: 'first' })
            }
          },
          AwaitExpression(node) {
            if (!inFunction(node)) context.report({ node, messageId: 'wait' })
          },
          ForOfStatement(node) {
            if (node.await && !inFunction(node)) context.report({ node, messageId: 'wait' })
          },
        }
      },
    },
    'template-lines': {
      meta: {
        type: 'problem',
        schema: [],
        messages: {
          start:
            'No line inside a template string may start with {{word}}. The bundler would read it as code or as a comment.',
        },
      },
      create(context) {
        return {
          TemplateElement(node) {
            // The first line continues the line the string opened on, so it never starts a line.
            for (const line of node.value.raw.split('\n').slice(1)) {
              const found = line.match(/^\s*(\/\/|\/\*|import\b|export\b)/)
              if (found) context.report({ node, messageId: 'start', data: { word: found[1] } })
            }
          },
        }
      },
    },
  },
}

// Prettier wraps code at 100 characters, but it never wraps a string, so one line of a screen once
// ran to 800 characters. docs/Development.md shows the two ways to shorten a line.
const longest = 140
const layout = {
  rules: {
    'line-length': {
      meta: {
        type: 'layout',
        schema: [],
        messages: {
          long:
            'This line has {{length}} characters. Keep it to {{longest}}: ' +
            'break it inside ${ }, or join shorter strings with +.',
        },
      },
      create(context) {
        return {
          Program(node) {
            context.sourceCode.lines.forEach((text, i) => {
              if (text.length > longest)
                context.report({
                  node,
                  loc: {
                    start: { line: i + 1, column: longest },
                    end: { line: i + 1, column: text.length },
                  },
                  messageId: 'long',
                  data: { length: text.length, longest },
                })
            })
          },
        }
      },
    },
  },
}

const unbundled = [
  ['ExportDefaultDeclaration', 'Use a named export.'],
  ['ExportAllDeclaration', 'Export each name where it is declared.'],
  ['ExportNamedDeclaration[source]', 'Export each name where it is declared.'],
  ['ExportNamedDeclaration[specifiers.length>0]', 'Export each name where it is declared.'],
  [
    'ExportNamedDeclaration > VariableDeclaration[declarations.length>1]',
    'Export one name per declaration.',
  ],
  ['ExportNamedDeclaration > ClassDeclaration', 'Export a function or a constant.'],
  [
    'ExportNamedDeclaration > VariableDeclaration[kind="let"]',
    'Export a constant or a function. Another module would never see a later value.',
  ],
  [
    'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator[id.type!="Identifier"]',
    'Export one name per declaration.',
  ],
  ['ExportNamedDeclaration > FunctionDeclaration[generator=true]', 'Export a plain function.'],
  ['ImportDefaultSpecifier', 'Use a named import.'],
  ['ImportSpecifier[imported.name="default"]', 'Use a named import.'],
  ['ImportDeclaration[source.value=/^[^.]/]', 'Import from a relative path.'],
  ['ImportExpression', 'Use a static import.'],
].map(([selector, fix]) => ({ selector, message: 'The bundler does not support this. ' + fix }))

// Safari before 16.4 cannot parse a look-behind. One such pattern would stop the whole script on those iPhones.
const lookbehind = {
  selector: 'Literal[regex.pattern=/\\(\\?<[=!]/]',
  message: 'No look-behind in a pattern: Safari before 16.4 cannot parse it.',
}
const staticBlock = {
  selector: 'StaticBlock',
  message: 'No static block in a class: Safari before 16.4 cannot parse it.',
}

const shared = {
  ...js.configs.recommended.rules,
  'no-unused-vars': [
    'error',
    { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true },
  ],
  'no-empty': ['error', { allowEmptyCatch: true }],
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'prefer-const': ['error', { destructuring: 'all' }],
  'no-var': 'error',
  // One name per declaration reads top to bottom and changes one line at a time.
  'one-var': ['error', 'never'],
  // engine.mjs refuses control characters in typed text on purpose.
  'no-control-regex': 'off',
}

export default [
  {
    ignores: [
      'node_modules/',
      '**/node_modules/',
      'Valo-Tour.js',
      'Valo-Evidence.js',
      'ethereum/run.mjs',
      'qa/',
    ],
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'module', globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: { layout },
    rules: { ...shared, 'layout/line-length': 'error' },
  },
  {
    // Everything that reaches a browser through bundle.mjs.
    files: ['ui/**/*.mjs', 'engine.mjs', 'portfolio.mjs', 'pilot-terms.mjs'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { bundler },
    rules: {
      'bundler/template-lines': 'error',
      'bundler/comment-lines': 'error',
      'bundler/module-shape': 'error',
      // A string that runs on after a backslash could start its next line with import or export.
      'no-multi-str': 'error',
      'no-restricted-syntax': ['error', ...unbundled, lookbehind, staticBlock],
    },
  },
  {
    // Built by esbuild, which lowers newer syntax for the browser.
    files: ['tour/src/**/*.mjs', 'ethereum/src/**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', globals: { ...globals.browser, ...globals.node } },
  },
  {
    // Shader code is compact on purpose, and a string cannot be broken inside one of its lines.
    files: ['tour/src/shaders.mjs'],
    rules: { 'layout/line-length': 'off' },
  },
]
