interface Drawn {
  slug: string;
  builds: readonly { slug: string }[];
  drawings: readonly { version?: string | undefined; expanded?: boolean | undefined; state?: string | undefined }[];
}

/**
 * The keys `DRAWINGS` must hold, no more and no fewer: each bag's slug, `<slug>#<version>` for a version drawn on its own,
 * `<slug>#expanded` for the size a bag expands to, and `<slug>#<state>` for each other state it is drawn in.
 */
export const drawingKeys = (models: readonly Drawn[]): string[] =>
  models.flatMap(({ slug, builds, drawings }) => {
    const versions = new Set(drawings.flatMap(({ version }) => version ?? []));
    for (const version of versions)
      if (!builds.some((build) => build.slug === version))
        throw new Error(`${slug}: a drawing names unknown version ${version}`);
    return [
      slug,
      ...[...versions].map((version) => `${slug}#${version}`),
      ...(drawings.some(({ expanded }) => expanded) ? [`${slug}#expanded`] : []),
      ...[...new Set(drawings.flatMap(({ state }) => state ?? []))].map((state) => `${slug}#${state}`),
    ];
  });
