import { createBrowserRouter, RouterProvider } from "react-router";
import Home from "./routes/home";
import Room from "./routes/room";
import Scores from "./routes/scores";

const router = createBrowserRouter([
  { path: "/", element: <Home /> },
  { path: "/room/:code", element: <Room /> },
  { path: "/scores", element: <Scores /> },
  { path: "*", element: <Home /> },
]);

export function App() {
  return <RouterProvider router={router} />;
}
