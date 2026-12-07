import Card from '@/components/ui/Card';
import Section, { SectionHeading } from '@/components/ui/Section';
import WorkflowStations from '@/components/home/WorkflowStations';
import { workflow } from '@/lib/content';

/** "Seven stations. One record.": the factory workflow explained station by station, then the three main controls. */
export default function Workflow() {
  return (
    <Section tint>
      <SectionHeading eyebrow={workflow.eyebrow} title={workflow.title} intro={workflow.intro} />
      <WorkflowStations stations={workflow.stations} labels={workflow.labels} />
      <div className="mt-6 grid gap-4 text-left md:grid-cols-3">
        {workflow.controls.map((c) => (
          <Card key={c.title}>
            <h3 className="text-2xl leading-tight font-bold tracking-[-0.03em]">{c.title}</h3>
            <p className="mt-3 text-muted">{c.text}</p>
          </Card>
        ))}
      </div>
    </Section>
  );
}
