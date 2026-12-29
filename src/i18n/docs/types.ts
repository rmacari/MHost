export interface DocCard {
  title: string;
  points: string[];
  link?: { label: string; href: string };
}

export interface DocSection {
  id: string;
  label: string;
  cards: DocCard[];
}

export interface DocsBundle {
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  emptyResult: (query: string) => string;
  sections: DocSection[];
}
