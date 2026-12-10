import WorkflowCanvas from "@/components/WorkflowCanvas";

export default function Home() {
  return (
    <main>
      <header className="topbar">
        <div>
          <h1>AI Workflow Builder</h1>
          <p>
            Drag, connect, and run small AI workflows in the browser — a mini
            version of what Mohsen built at work.
          </p>
        </div>
        <span className="badge">Demo mode: no API key needed</span>
      </header>
      <WorkflowCanvas />
    </main>
  );
}
