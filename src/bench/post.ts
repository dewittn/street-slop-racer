export async function post(path: string, body: BodyInit): Promise<void> {
  const response = await fetch(path, { method: "POST", body });
  if (!response.ok) throw new Error(`The local server refused ${path}.`);
}

export async function postPicture(name: string, canvas: HTMLCanvasElement): Promise<void> {
  const file = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!file) throw new Error(`The picture of ${name} could not be saved.`);
  await post(`/picture/${name}`, file);
}
