declare module "*.html" {
  const page: import("bun").HTMLBundle;
  export default page;
}
declare module "*.css";
