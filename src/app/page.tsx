'use client'

import Link from 'next/link'
import Image from 'next/image'
import { ChevronDown } from 'lucide-react'
import styles from './landing.module.css'
import { useTr } from '@/lib/i18n/client'

export default function LandingPage() {
  return (
    <div className={styles.landing}>
      <HeroSection />
      <WorkflowSection />
      <FAQSection />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            name: 'METARDU',
            applicationCategory: 'BusinessApplication',
            operatingSystem: 'Web',
            featureList: [
              'Survey project and field record management',
              'Survey computation and review workflows',
              'Draft mapping and document exports',
            ],
          }),
        }}
      />
    </div>
  )
}

function HeroSection() {
  const tr = useTr()
  return (
    <section aria-labelledby="landing-title" className={styles.hero}>
      <div className={styles.heroGrid}>
        <div className={styles.heroCopy}>
          <h1 id="landing-title" className={styles.heroTitle}>
            {tr('landing.heroTitleLead')}{' '}<span className={styles.heroAccent}>{tr('landing.heroTitleAccent')}</span>
          </h1>
          <p className={styles.heroLead}>
            {tr('landing.heroLead')}
          </p>
          <div className={styles.heroActions}>
            <Link href="/demo" prefetch={false} className={styles.primaryAction}>
              {tr('landing.tryDemo')} <span aria-hidden>↗</span>
            </Link>
            <Link href="/register" prefetch={false} className={styles.secondaryAction}>
              {tr('landing.createAccount')} <span aria-hidden>↗</span>
            </Link>
          </div>
          <p className={styles.heroNote}>{tr('landing.heroNote')} <Link href="/install" prefetch={false} className="underline underline-offset-4">{tr('landing.installMetardu')}</Link></p>
        </div>

        <figure className={styles.heroPhoto}>
          <div className={styles.heroPhotoFrame}>
            <Image
              src="/landing/product-survey-review.webp"
              alt={tr('landing.heroImageAlt')}
              fill
              priority
              fetchPriority="high"
              sizes="(max-width: 600px) calc(100vw - 2rem), (max-width: 808px) calc(100vw - 3rem), (max-width: 900px) 760px, (max-width: 1368px) 44vw, 580px"
              className={styles.heroPhotoImage}
            />
          </div>
          <figcaption className={styles.photoCredit}>
            {tr('landing.heroCaption')}
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

function WorkflowSection() {
  const tr = useTr()
  const steps = [
    { number: '01', title: tr('landing.workflowStep1Title'), description: tr('landing.workflowStep1Desc') },
    { number: '02', title: tr('landing.workflowStep2Title'), description: tr('landing.workflowStep2Desc') },
    { number: '03', title: tr('landing.workflowStep3Title'), description: tr('landing.workflowStep3Desc') },
  ]
  return (
    <section id="workflow" aria-labelledby="workflow-heading" className={styles.workflow}>
      <div className={styles.workflowInner}>
        <div className={styles.workflowCopy}>
          <p className={styles.sectionEyebrow}>{tr('landing.workflowEyebrow')}</p>
          <h2 id="workflow-heading" className={styles.workflowTitle}>{tr('landing.workflowTitle')}</h2>
          <ol className={styles.workflowSteps}>
            {steps.map((step) => (
              <li className={styles.workflowStep} key={step.number}>
                <span className={styles.workflowNumber}>{step.number}</span>
                <div>
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </div>
              </li>
            ))}
          </ol>
          <Link href="/field" prefetch={false} className={styles.workflowLink}>{tr('landing.exploreField')} <span aria-hidden>↗</span></Link>
        </div>

        <figure className={styles.workflowPhoto}>
          <div className={styles.workflowPhotoFrame}>
            <Image
              src="/landing/field-levelling.webp"
              alt={tr('landing.workflowImageAlt')}
              fill
              loading="lazy"
              sizes="(max-width: 600px) calc(100vw - 2rem), (max-width: 900px) 46vw, (max-width: 1368px) 42vw, 548px"
              className={styles.workflowPhotoImage}
            />
          </div>
          <figcaption className={styles.photoCredit}>
            Reference field levelling photograph by{' '}
            <a href="https://commons.wikimedia.org/wiki/File:Survey_level_and_field_technician.jpg" target="_blank" rel="noreferrer">Cvstr / HR Surveyors</a>
            {' · '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
            {' · resized for display'}
          </figcaption>
        </figure>
      </div>
    </section>
  )
}

function FAQSection() {
  const tr = useTr()
  const faqs = [
    { q: tr('landing.faq1q'), a: tr('landing.faq1a') },
    { q: tr('landing.faq2q'), a: tr('landing.faq2a') },
    { q: tr('landing.faq3q'), a: tr('landing.faq3a') },
    { q: tr('landing.faq4q'), a: tr('landing.faq4a') },
  ]
  return (
    <section aria-labelledby="faq-heading" className={styles.faq}>
      <div className={styles.faqInner}>
        <div className={styles.faqHeading}>
          <p className={styles.sectionEyebrow}>{tr('landing.faqEyebrow')}</p>
          <h2 id="faq-heading">{tr('landing.faqTitle')}</h2>
        </div>
        <ul className={styles.faqList}>
          {faqs.map((faq) => (
            <li key={faq.q}>
              <details className={styles.faqItem}>
                <summary>
                  <span>{faq.q}</span>
                  <ChevronDown className={styles.faqChevron} aria-hidden />
                </summary>
                <p>{faq.a}</p>
              </details>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.planLink}><Link href="/pricing" prefetch={false}>{tr('landing.viewPlans')}</Link></div>
    </section>
  )
}
