import api from '@/api/client';
import type {
  BusinessTerm,
  BusinessTermPayload,
  CatalogEntry,
  MetricDefinition,
  MetricPayload,
  PublishTablePayload,
} from '@/lib/types';

export const catalogApi = {
  entries(publishedOnly = false) {
    return api.get<CatalogEntry[]>('/catalog', {
      params: { published_only: publishedOnly },
    });
  },

  publish(payload: PublishTablePayload) {
    return api.post<CatalogEntry>('/catalog/publish', payload);
  },

  glossary() {
    return api.get<BusinessTerm[]>('/catalog/glossary');
  },

  createGlossary(payload: BusinessTermPayload) {
    return api.post<BusinessTerm>('/catalog/glossary', payload);
  },

  metrics(certifiedOnly = false) {
    return api.get<MetricDefinition[]>('/catalog/metrics', {
      params: { certified_only: certifiedOnly },
    });
  },

  createMetric(payload: MetricPayload) {
    return api.post<MetricDefinition>('/catalog/metrics', payload);
  },

  certifyMetric(metricId: number) {
    return api.patch<MetricDefinition>(`/catalog/metrics/${metricId}`, {
      status: 'certified',
    });
  },
};
