import { Component, type ReactNode } from 'react';
import { Empty } from './ui';
export class GraphCanvasBoundary extends Component<
  { children: ReactNode; onList: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <Empty
        title="图谱显示失败，可切换列表继续查看"
        action={<button onClick={this.props.onList}>切换列表</button>}
      />
    ) : (
      this.props.children
    );
  }
}
