// Lint settings. Run with: npm run lint
import js from '@eslint/js'
import globals from 'globals'

// bundle.mjs finds imports, exports and comments by line. These rules keep what it assumes true,
// so a module that passes here also builds.
const bundler = {
  rules: {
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
  ['ImportDefaultSpecifier', 'Use a named import.'],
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
    files: ['ui/**/*.mjs', 'engine.mjs', 'portfolio.mjs'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { bundler },
    rules: {
      'bundler/template-lines': 'error',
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
