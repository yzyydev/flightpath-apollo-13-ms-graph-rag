// The SVG uses a circle inside each square. Coordinates are left, top
// and side length in pixels in the original NASA images.
import apollo from "./photos/patch.png?square=50,50,756&w=384&grayscale&quality=86&format=webp";
import lovell from "./photos/crew.jpg?square=468,256,267&w=240&grayscale&quality=83&format=webp";
import haise from "./photos/crew.jpg?square=141,222,286&w=240&grayscale&quality=83&format=webp";
import swigert from "./photos/crew.jpg?square=722,273,238&grayscale&quality=83&format=webp";

export const portraits: Record<string, string> = {
  apollo,
  lovell,
  haise,
  swigert,
};
