import { createBrowserRouter, RouterProvider } from "react-router";
import Home from "./routes/home";
import Room from "./routes/room";

const router = createBrowserRouter([
  { path: "/", element: <Home /> },
  { path: "/room/:code", element: <Room /> },
  { path: "*", element: <Home /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
