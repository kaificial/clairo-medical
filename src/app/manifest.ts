import type { MetadataRoute } from "next";

/** Lets Clairo be added to a home screen and opened like an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Clairo",
    short_name: "Clairo",
    description:
      "Understand your medical report. Read, search and check lab results on your own device.",
    start_url: "/viewer",
    display: "standalone",
    background_color: "#f6f1e3",
    theme_color: "#f6f1e3",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
