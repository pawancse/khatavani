import Link from '@docusaurus/Link';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Layout from '@theme/Layout';
import clsx from 'clsx';
import type { ReactNode } from 'react';

import styles from './index.module.css';

function HomepageHero(): ReactNode {
  const { siteConfig } = useDocusaurusContext();
  return (
    <header className={clsx('hero hero--primary', styles.heroBanner)}>
      <div className="container">
        <h1 className="hero__title">{siteConfig.title}</h1>
        <p className="hero__subtitle">{siteConfig.tagline}</p>
        <div className={styles.buttons}>
          <Link className="button button--secondary button--lg" to="/docs/intro">
            Get Started →
          </Link>
          <Link
            className="button button--outline button--secondary button--lg"
            to="/docs/api"
          >
            API Reference
          </Link>
        </div>
      </div>
    </header>
  );
}

type FeatureItem = {
  title: string;
  description: string;
};

const features: FeatureItem[] = [
  {
    title: 'Offline-First POS',
    description:
      'Bills, inventory, and khata work without internet. WatermelonDB syncs to PostgreSQL via PowerSync when connectivity returns.',
  },
  {
    title: 'GST-Ready',
    description:
      'All money stored as paise (integers). GST calculated with basis-point precision. GSTR-1/3B export built in.',
  },
  {
    title: 'Zero Hardware',
    description:
      'Any Android or iOS phone becomes a full POS terminal. No barcode scanner, no printer, no dedicated hardware required.',
  },
];

function Feature({ title, description }: FeatureItem): ReactNode {
  return (
    <div className="col col--4">
      <div className="text--center padding-horiz--md padding-vert--lg">
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
    </div>
  );
}

export default function Home(): ReactNode {
  return (
    <Layout description="Zero-hardware, GST-ready POS and local commerce platform for Indian shopkeepers.">
      <HomepageHero />
      <main>
        <section className={styles.features}>
          <div className="container">
            <div className="row">
              {features.map((props) => (
                <Feature key={props.title} {...props} />
              ))}
            </div>
          </div>
        </section>
      </main>
    </Layout>
  );
}
