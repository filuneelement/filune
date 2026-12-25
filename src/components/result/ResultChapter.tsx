import type { ReadingSection } from '../../lib/product/readingV2'

type ResultChapterProps = {
  number: number
  title: string
} & ({ sections: ReadingSection[] } | {
  paragraphs: { text: string }[]
  emphasis?: string
  callout?: string
  emptyMessage?: string
})

export default function ResultChapter(props: ResultChapterProps) {
  const { number, title } = props
  if ('sections' in props) return <article className="result-chapter">
    <h2>{number}. {title}</h2>
    {props.sections.map((section, index) => <section key={index}>
      {section.period && <p><small>{section.period}</small></p>}
      {section.heading && <h3><strong>{section.heading}</strong></h3>}
      {section.paragraphs.map((text, paragraph) => <p key={paragraph}>{text}</p>)}
    </section>)}
  </article>
  const { paragraphs, emphasis, callout, emptyMessage } = props
  const [lead, ...body] = paragraphs
  if (!lead && !emptyMessage) return null

  return (
    <article className="result-chapter">
      <span className="result-chapter__number" aria-hidden="true">{String(number).padStart(2, '0')}</span>
      <h2>{title}</h2>
      <p className="result-chapter__lead">{lead?.text ?? emptyMessage}</p>
      {body.map(paragraph => <p key={paragraph.text}>{paragraph.text}</p>)}
      {emphasis && <p><strong>{emphasis}</strong></p>}
      {callout && <aside className="result-chapter__callout">{callout}</aside>}
    </article>
  )
}
