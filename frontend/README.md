# Spindle frontend

React 19 + TypeScript + Vite web app for Spindle. See the main [README](../README.md) for setup.

```bash
npm install
npm run dev      # http://localhost:5173, proxies /api to the backend on :8000
npm run build    # production build in dist/, served by the backend
npm test         # vitest
```

Layout:

- `src/pages/`: Shelf, Library, and the disc workspace (Build, Design / Art Studio, Burn)
- `src/components/playlist/`: track list, capacity meter, trim editor, transition preview
- `src/components/art/`: editor canvas (Konva), layer and property panels, templates, export, 3D case
- `src/lib/art/`: the art engine. Layers are laid out in millimetres into draw operations, which are painted
  on a canvas (editor, PNG, 3D textures) or into the print PDF.
- `src/store/`: zustand stores (library, current disc with debounced saving and undo history, toasts)
