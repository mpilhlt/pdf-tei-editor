import { nodeResolve } from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';

// Written to app/src/generated/ for development mode; the build copies it to app/dist/ (scripts/build/build.js)
export default {
  input: 'app/src/highlight-bundle.js',
  output: {
    file: 'app/src/generated/highlight.js',
    format: 'iife',
    name: 'HighlightBundle'
  },
  plugins: [
    nodeResolve(),
    commonjs({
      include: /node_modules/,
      transformMixedEsModules: true
    })
  ]
};
