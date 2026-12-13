import { lazy, Suspense } from "react";
import { createBrowserRouter, RouterProvider } from "react-router";
import Shell from "./components/Shell";
import BuildPage from "./pages/BuildPage";
import BurnPage from "./pages/BurnPage";
import DiscLayout from "./pages/DiscLayout";
import LibraryPage from "./pages/LibraryPage";
import ShelfPage from "./pages/ShelfPage";

// The art studio carries the canvas editor; load it when first opened.
const ArtStudio = lazy(() => import("./pages/ArtStudio"));

const router = createBrowserRouter([
  {
    path: "/",
    element: <Shell />,
    children: [
      { index: true, element: <ShelfPage /> },
      { path: "shelf", element: <ShelfPage /> },
      { path: "library", element: <LibraryPage /> },
      {
        path: "disc/:id",
        element: <DiscLayout />,
        children: [
          { index: true, element: <BuildPage /> },
          { path: "art", element: <Suspense fallback={null}><ArtStudio /></Suspense> },
          { path: "burn", element: <BurnPage /> },
        ],
      },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
