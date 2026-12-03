/**
 * The two schema.org entities other markup points at: the company and the
 * person who runs it. Defined once so the home page's Organization and every
 * blog post's publisher and author carry the same @id, name and logo, which is
 * how search and answer engines tie them to one entity across pages. Each page
 * repeats the name and logo next to the @id because engines do not follow an
 * @id to another page. Matches "Who we are" on /privacy and /terms.
 */

/** The company. The home page adds its address, email and profiles. */
export function organizationRef(site: URL | string) {
  const home = new URL("/", site).href;
  return {
    "@type": "Organization",
    "@id": `${home}#organization`,
    name: "PocketChomp",
    url: home,
    logo: new URL("/web-app-manifest-512x512.png", site).href,
  };
}

/** The founder: the home page's Organization.founder and every blog post's author. */
export function founder(site: URL | string) {
  return {
    "@type": "Person",
    "@id": `${new URL("/", site).href}#founder`,
    name: "Josh Del Vecchio",
    jobTitle: "Founder",
  };
}
