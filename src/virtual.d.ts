// The package folders on disk, read by host/vite.ts when the app is served or built.
declare module 'virtual:revival/library' {
    import type { Library } from './model/packages';
    const library: Library;
    export default library;
}
