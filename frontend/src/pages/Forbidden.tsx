import ErrorPage from '../components/ErrorPage'

export default function Forbidden() {
  return <ErrorPage code="403" tabTitle="Access denied" title="You do not have access" lead="Your role cannot open this page." />
}
