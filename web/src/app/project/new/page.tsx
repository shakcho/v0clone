import { CreateProjectForm } from '@/components/projects/create-project-form';

export default function NewProjectPage() {
  return (
    <div className="container py-8">
      <div className="flex items-center justify-center min-h-[calc(100vh-10rem)]">
        <CreateProjectForm />
      </div>
    </div>
  );
}
