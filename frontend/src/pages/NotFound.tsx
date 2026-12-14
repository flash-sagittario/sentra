import ErrorPage from '../components/ErrorPage'

export default function NotFound() {
  return <ErrorPage code="404" tabTitle="Page not found" title="Page not found" lead="This page does not exist or has been moved." />
}
