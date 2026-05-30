// Vite ?inline / ?raw CSS import declarations for the renderer bundle.
declare module '*.css?inline' {
  const css: string;
  export default css;
}
declare module '*.css' {
  const css: string;
  export default css;
}
