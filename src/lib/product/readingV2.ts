export type ReadingSection = { period: string; heading: string; paragraphs: string[] }
export type ReadingV2 = {
  greeting: string[]
  chapters: { number: number; title: string; sections: ReadingSection[] }[]
  closing: string[]
}
