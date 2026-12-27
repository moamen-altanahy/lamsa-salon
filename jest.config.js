/** Jest runs the TypeScript sources directly through ts-jest: the unit tests import from src/. */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  // The product source is checked strictly by `npm run typecheck` (tsc --strict over src/).
  // Test files are fixtures with deliberately partial rows, so ts-jest compiles them without
  // strict mode instead of forcing every fixture to invent fields it does not need.
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: { module: 'commonjs', target: 'ES2022', strict: false, esModuleInterop: true } }],
  },
  collectCoverageFrom: ['src/lib/**/*.ts', 'src/api/**/*.ts', 'src/status/**/*.ts'],
  reporters: ['default', ['jest-junit', { outputDirectory: '.', outputName: 'junit.xml' }]],
};
