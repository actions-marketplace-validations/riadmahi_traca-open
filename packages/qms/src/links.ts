import type { Item } from "./item.ts";
import {
  isLinkType,
  LINK_RULES,
  LINK_TYPES,
  type InverseLinkType,
  type LinkType,
} from "./kinds.ts";

/** A link between two ids. `from` is the item that wrote it, unless the type is an inverse. */
export type Link = {
  type: LinkType | InverseLinkType;
  from: string;
  to: string;
};

/** The links written in one file; `index` is the position in its list. */
export function writtenLinks(
  item: Item,
): { type: LinkType; to: string; index: number }[] {
  const links: Partial<Record<LinkType, string[]>> =
    "links" in item.data ? (item.data.links ?? {}) : {};
  return LINK_TYPES.flatMap((type) =>
    (links[type] ?? []).map((to, index) => ({ type, to, index })),
  );
}

/** The links as written in the files: TEST-013 verifies REQ-042. */
export function linksOf(items: Item[]): Link[] {
  return items.flatMap((item) =>
    writtenLinks(item).map(({ type, to }) => ({
      type,
      from: item.data.id,
      to,
    })),
  );
}

/** The other direction, never written in a file: REQ-042 is verified by TEST-013. */
export function inverseLinks(links: Link[]): Link[] {
  return links.flatMap((link) =>
    isLinkType(link.type)
      ? [
          {
            type: LINK_RULES[link.type].inverse,
            from: link.to,
            to: link.from,
          },
        ]
      : [],
  );
}
