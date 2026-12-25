import { useEffect, useState } from 'react'
import type { Locale } from '../i18n'
import { readPurchasedResult, type PublishedReading } from '../lib/product/purchasedReading'
import ResultChapter from './result/ResultChapter'

const labels = {
  ko: ['통변 불러오는 중', '통변을 불러오지 못했습니다.'],
  ja: ['鑑定を読み込み中', '鑑定を読み込めませんでした。'],
  en: ['Loading your reading', 'Your reading could not be loaded.'],
}

export default function PurchasedReading({ id, locale }: { id: string; locale: Locale }) {
  const [reading, setReading] = useState<PublishedReading>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    setReading(undefined)
    setFailed(false)
    void readPurchasedResult(id).then(result => {
      if (!active) return
      if (result) setReading(result)
      else setFailed(true)
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [id])
  if (!reading) return <p role="status">{labels[locale][failed ? 1 : 0]}</p>
  if ('closing' in reading) return <section className="result-screen" lang={reading.locale}>
    <div className="result-content result-chapters">
      <h1>{reading.greeting[0]}</h1>
      {reading.greeting.slice(1).map((text, index) => <p key={index}>{text}</p>)}
      {reading.chapters.map(chapter => <ResultChapter key={chapter.number} number={chapter.number}
        title={chapter.title} sections={chapter.sections} />)}
      <hr />
      {reading.closing.map((text, index) => <p key={index}>{text}</p>)}
    </div>
  </section>
  return <section className="result-screen" lang={reading.locale}>
    {reading.greeting && <h1>{reading.greeting}</h1>}
    {reading.intro?.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    <div className="result-content result-chapters">
      {reading.chapters.map((chapter, index) => <ResultChapter key={index} number={index + 1}
        title={chapter.subtitle} paragraphs={chapter.paragraphs.map(text => ({ text }))} />)}
    </div>
  </section>
}
