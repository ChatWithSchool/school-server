/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/src/test-setup.ts'],
  // npm run test:coverage. One module: see the tests guide (guides/tests.html in school-docs).
  collectCoverageFrom: ['src/**/*.ts'],
  coveragePathIgnorePatterns: ['\\.test\\.ts$', '/src/seed/', '/src/test-setup\\.ts$'],
  coverageReporters: ['text', 'html'],
};
