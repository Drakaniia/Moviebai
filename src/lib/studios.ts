import { runDetailSlot, tmdbGet, tmdbImage } from "./tmdb-client.ts";

export interface Studio {
  id: number;
  name: string;
  logo: string | null;
}

// TMDB production company IDs. The bundled marks come from /company/{id}/images.
function featured(id: number, name: string): Studio {
  return { id, name, logo: `/studios/${id}.png` };
}

export const FEATURED_STUDIOS = [
  featured(4, "Paramount Pictures"),
  featured(41077, "A24"),
  featured(33, "Universal Pictures"),
  featured(174, "Warner Bros. Pictures"),
  featured(3, "Pixar"),
  featured(2, "Walt Disney Pictures"),
  featured(420, "Marvel Studios"),
  featured(1, "Lucasfilm"),
  featured(25, "20th Century Fox"),
  featured(5, "Columbia Pictures"),
  featured(21, "Metro-Goldwyn-Mayer"),
  featured(521, "DreamWorks Animation"),
  featured(10342, "Studio Ghibli"),
  featured(1632, "Lionsgate"),
  featured(12, "New Line Cinema"),
  featured(923, "Legendary Pictures"),
  featured(3172, "Blumhouse Productions"),
  featured(90733, "NEON"),
  featured(10146, "Focus Features"),
  featured(127929, "Searchlight Pictures"),
  featured(2251, "Sony Pictures Animation"),
  featured(6704, "Illumination"),
  featured(559, "TriStar Pictures"),
  featured(7, "DreamWorks Pictures"),
  featured(56, "Amblin Entertainment"),
  featured(14, "Miramax"),
  featured(882, "TOHO"),
  featured(9996, "Syncopy"),
  featured(127928, "20th Century Studios"),
  featured(82819, "Skydance Media"),
];

export function readCompanyIds(params: Pick<URLSearchParams, "getAll">): number[] {
  const ids = params.getAll("company").map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
  return [...new Set(ids)];
}

interface Company {
  id: number;
  name: string;
  origin_country?: string;
  logo_path?: string | null;
}

function studioFromCompany(company: Company): Studio {
  const country = company.origin_country;
  return {
    id: company.id,
    name: country ? `${company.name} (${country})` : company.name,
    logo: tmdbImage(company.logo_path, "w185"),
  };
}

export async function searchStudios(key: string, query: string, page = 1) {
  const data = await tmdbGet<{ results: Company[]; total_pages: number }>(
    key, "/search/company", { query, page },
  );
  return { studios: data.results.map(studioFromCompany), hasMore: page < Math.min(data.total_pages, 500) };
}

export async function getStudio(key: string, id: number): Promise<Studio> {
  return runDetailSlot(async () => studioFromCompany(await tmdbGet<Company>(key, `/company/${id}`)));
}
