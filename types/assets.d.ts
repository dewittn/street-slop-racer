declare module "*.html" {
  const page: import("bun").HTMLBundle;
  export default page;
}
declare module "*.css";
declare module "*.webp" {
  const url: string;
  export default url;
}
declare module "*.jpg" {
  const url: string;
  export default url;
}
