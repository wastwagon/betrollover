/** API-Sports player photos and club logos are small square images (~150px). */
export function isApiSportsThumbnail(url: string | null | undefined): boolean {
  return !!url && /^https:\/\/media\.api-sports\.io\//i.test(url);
}
