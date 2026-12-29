import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "../components/ui/empty.tsx";

export const NotFoundPage = () => (
  <Empty>
    <EmptyHeader>
      <EmptyTitle>No such page</EmptyTitle>
      <EmptyDescription>
        <a href="/">Go to Today</a>
      </EmptyDescription>
    </EmptyHeader>
  </Empty>
);
